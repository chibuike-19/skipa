// Errors and monitoring, the alert centre and Support for the super admin (Admin-A09; ER-09, ER-11,
// 14.4, 11.1, HP-02, HP-13). Every figure is the API's: error counts by code and store over a
// period, service health, platform alerts by state, every store's tickets, and Skipa's own FAQs.
// Support agents read all of it; acknowledging alerts, resolving an error code and editing FAQs
// need `admin.config`.
//
// Gaps 96–98: the sessions' error rate per release and errors by browser, the newest event of a
// code with its logs, marking a code resolved in a release, support's own figures, a ticket's
// thread, and each FAQ's topic and use.
import { ERRORS, type ErrorCode } from '@skipa/contracts/errors';
import { unwrap, type Schema } from '@skipa/api-client';
import type { Status } from '@skipa/ui';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../../api.ts';

export type ErrorSummary = Schema<'ErrorSummary'>;
export type ServiceHealth = Schema<'ServiceHealth'>;
export type Alert = Schema<'Alert'>;
export type Ticket = Schema<'Ticket'>;
export type Faq = Schema<'Faq'>;
export type FaqInput = Schema<'FaqInput'>;
export type Severity = Alert['severity'];
export type ErrorEvent = Schema<'ErrorEvent'>;
export type ErrorsOverview = Schema<'ErrorsSummary'>;
export type TicketMessage = Schema<'TicketMessage'>;
export type FaqTopic = NonNullable<Faq['topic']>;

// ---- errors (ER-11) ----------------------------------------------------------------------------

export const ERROR_PERIODS = ['day', 'week', 'month'] as const;
export type ErrorPeriod = (typeof ERROR_PERIODS)[number];
const SPAN_MS: Record<ErrorPeriod, number> = {
  day: 24 * 3_600_000,
  week: 7 * 24 * 3_600_000,
  month: 30 * 24 * 3_600_000,
};
export const isErrorPeriod = (v: unknown): v is ErrorPeriod =>
  ERROR_PERIODS.includes(v as ErrorPeriod);

/** The code prefixes the API filters on (`module`), from the catalogue, in its order. */
export const MODULES: string[] = [
  ...new Set(Object.keys(ERRORS).map((code) => code.split('-')[0] ?? code)),
];

export interface ErrorFilter {
  period: ErrorPeriod;
  module?: string;
  organisationId?: string;
  release?: string;
  browser?: string;
}

export const errorsQuery = (filter: ErrorFilter) =>
  queryOptions({
    queryKey: ['admin', 'errors', filter] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/admin/errors', {
          params: {
            query: {
              // The window ends now: computed when fetched, so a refetch moves it along.
              from: new Date(Date.now() - SPAN_MS[filter.period]).toISOString(),
              ...(filter.module === undefined ? {} : { module: filter.module }),
              ...(filter.organisationId === undefined
                ? {}
                : { organisationId: filter.organisationId }),
              ...(filter.release === undefined ? {} : { release: filter.release }),
              ...(filter.browser === undefined ? {} : { browser: filter.browser }),
            },
          },
        }),
      ),
    staleTime: 0,
    refetchInterval: 60_000,
  });

/** Sessions and the error rate over the period, per release, and errors by browser (gap 96). */
export const errorsOverviewQuery = (period: ErrorPeriod) =>
  queryOptions({
    queryKey: ['admin', 'errors', 'summary', period] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/admin/errors/summary', {
          params: { query: { from: new Date(Date.now() - SPAN_MS[period]).toISOString() } },
        }),
      ),
    staleTime: 0,
    refetchInterval: 60_000,
  });

export interface ReleaseChange {
  release: string;
  previous: string;
  /** Percentage points, newest minus the one before. */
  points: number;
  firstSeenAt: string;
}

/** ER-12: the newest release with sessions against the app's release before it. */
export function releaseChange(overview: ErrorsOverview | undefined): ReleaseChange | null {
  const list = [...(overview?.releases ?? [])]
    .filter((r) => r.errorRatePct !== null)
    .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt) || b.sessions - a.sessions);
  for (const r of list) {
    const app = r.release.split('@')[0];
    const before = list.find(
      (x) => x !== r && x.release.split('@')[0] === app && x.firstSeenAt < r.firstSeenAt,
    );
    if (before !== undefined)
      return {
        release: r.release,
        previous: before.release,
        points: Math.round(((r.errorRatePct ?? 0) - (before.errorRatePct ?? 0)) * 10) / 10,
        firstSeenAt: r.firstSeenAt,
      };
  }
  return null;
}

/** The newest event of a code (gap 97); a 404 when none is indexed. */
export const latestErrorQuery = (code: string) =>
  queryOptions({
    queryKey: ['admin', 'errors', 'latest', code] as const,
    queryFn: () =>
      unwrap(api.GET('/v1/admin/errors/{code}/latest', { params: { path: { code } } })),
    staleTime: 0,
    retry: false,
  });

/** Mark a code resolved in a release (gap 97); seen again in a later release, it reopens. */
export function useResolveError(code: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { release: string; note: string | null }) =>
      unwrap(
        api.POST('/v1/admin/errors/{code}/resolve', {
          params: { path: { code } },
          body: { release: input.release, ...(input.note === null ? {} : { note: input.note }) },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'errors'] });
    },
  });
}

export const healthQuery = queryOptions({
  queryKey: ['admin', 'health'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/health')),
  staleTime: 0,
  refetchInterval: 60_000,
});

/** The catalogue's entry for a code the API sends; undefined for one it doesn't know. */
export const errorDefinition = (code: string) =>
  code in ERRORS ? ERRORS[code as ErrorCode] : undefined;

export interface ErrorFigures {
  events: number;
  codes: number;
  critical: number;
  criticalCodes: string[];
}

export function errorFigures(rows: readonly ErrorSummary[]): ErrorFigures {
  const critical = rows.filter((r) => r.severity === 'critical');
  return {
    events: rows.reduce((n, r) => n + r.count, 0),
    codes: new Set(rows.map((r) => r.code)).size,
    critical: critical.reduce((n, r) => n + r.count, 0),
    criticalCodes: [...new Set(critical.map((r) => r.code))],
  };
}

/** One code's rows (one per store), most events first, with their totals. */
export function codeDetail(rows: readonly ErrorSummary[], code: string) {
  const mine = rows.filter((r) => r.code === code).sort((a, b) => b.count - a.count);
  const first = mine[0];
  if (first === undefined) return null;
  const rank = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  return {
    rows: mine,
    message: first.message,
    severity: mine.reduce((s, r) => (rank[r.severity] < rank[s] ? r.severity : s), first.severity),
    count: mine.reduce((n, r) => n + r.count, 0),
    lastSeenAt: mine.reduce((t, r) => (r.lastSeenAt > t ? r.lastSeenAt : t), first.lastSeenAt),
    releases: [...new Set(mine.map((r) => r.release).filter((r) => r !== undefined))],
    mostly: first.storeName ?? null,
    glitchtipUrl: mine.find((r) => safeUrl(r.glitchtipUrl) !== null)?.glitchtipUrl ?? null,
  };
}

/** Only https links leave the app (GlitchTip). */
export function safeUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export const HEALTH_ORDER: Record<ServiceHealth['status'], number> = { bad: 0, warn: 1, ok: 2 };

// ---- alerts (14.4) -----------------------------------------------------------------------------

/** The API's `status` filter: active (open and acknowledged) by default. */
export const ALERT_TABS = ['active', 'open', 'acknowledged', 'resolved', 'all'] as const;
export type AlertTab = (typeof ALERT_TABS)[number];
export const isAlertTab = (v: unknown): v is AlertTab => ALERT_TABS.includes(v as AlertTab);

export const alertsQuery = (status: AlertTab) =>
  infiniteQueryOptions({
    queryKey: ['admin', 'alerts', 'list', status] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/admin/alerts', {
          params: { query: { status, ...(pageParam === null ? {} : { cursor: pageParam }) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
    refetchInterval: 30_000,
  });

/** Open platform alerts for the side panel on Errors (the bell's query). */
export const openAlertsQuery = queryOptions({
  queryKey: ['admin', 'alerts', 'open'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/alerts', { params: { query: { status: 'open' } } })),
  staleTime: 15_000,
});

export const ALERT_CHIP: Record<Alert['status'], Status> = {
  open: 'new',
  acknowledged: 'in-progress',
  resolved: 'resolved',
};

/** Acknowledging stops Telegram re-sending a critical alert; the bell and Overview refresh. */
export function useAcknowledge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (alertId: string) => {
      await unwrap(
        api.POST('/v1/admin/alerts/{alertId}/acknowledge', { params: { path: { alertId } } }),
      );
    },
    onSettled: () => {
      for (const queryKey of [
        ['admin', 'alerts'],
        ['admin', 'overview'],
      ])
        void queryClient.invalidateQueries({ queryKey });
    },
  });
}

/** Only paths inside this app: links come from the server, never followed off-site. */
export const internalPath = (path: string | null | undefined): string | null =>
  typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path : null;

// ---- support (11.1, HP-13) ---------------------------------------------------------------------

export const SUPPORT_TABS = ['all', 'escalated', 'faqs'] as const;
export type SupportTab = (typeof SUPPORT_TABS)[number];
export const isSupportTab = (v: unknown): v is SupportTab => SUPPORT_TABS.includes(v as SupportTab);

export const ticketsQuery = (escalated: boolean | null) =>
  infiniteQueryOptions({
    queryKey: ['admin', 'tickets', escalated] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/admin/support/tickets', {
          params: {
            query: {
              ...(escalated === null ? {} : { escalated }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
    refetchInterval: 30_000,
  });

/** Open and escalated now; the median first reply and the help chat over 30 days (gap 98). */
export const supportSummaryQuery = queryOptions({
  queryKey: ['admin', 'support', 'summary'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/support/summary')),
  staleTime: 0,
  refetchInterval: 30_000,
});

/** A ticket and its whole thread, the store's internal notes included (HP-13, gap 98). */
export const adminTicketQuery = (ticketId: string) =>
  queryOptions({
    queryKey: ['admin', 'tickets', 'one', ticketId] as const,
    queryFn: () =>
      unwrap(api.GET('/v1/admin/support/tickets/{ticketId}', { params: { path: { ticketId } } })),
    staleTime: 0,
  });

/** HP-12's first-reply target, in minutes. */
export const FIRST_REPLY_TARGET_MINUTES = 15;

export const TICKET_CHIP: Record<Ticket['status'], Status> = {
  new: 'new',
  in_progress: 'in-progress',
  waiting_for_shopper: 'waiting',
  resolved: 'resolved',
};

/** HP-12: no reply yet and past the first-reply time. */
export const pastTarget = (t: Ticket, now: Date): boolean =>
  t.status === 'new' &&
  t.firstReplyDueAt !== undefined &&
  Date.parse(t.firstReplyDueAt) < now.getTime();

// ---- platform FAQs (HP-02) ---------------------------------------------------------------------

const FAQS_KEY = ['admin', 'faqs'] as const;

export const platformFaqsQuery = queryOptions({
  queryKey: FAQS_KEY,
  queryFn: () => unwrap(api.GET('/v1/admin/faqs')),
  staleTime: 0,
});

/** An FAQ's topic: the ticket categories plus account (gap 98). */
export const FAQ_TOPICS: readonly FaqTopic[] = [
  'payment',
  'refund',
  'wrong_price',
  'exit',
  'app',
  'account',
  'other',
];

/** The shopper app's help screens an answer can be suggested on (HelpHost screens). */
export const HELP_SCREENS = ['scan', 'cart', 'pay', 'confirming', 'receipt', 'refund'] as const;

/** Order states worth tying an answer to (contract Order.status). */
export const FAQ_ORDER_STATES = [
  'pending',
  'paid',
  'failed',
  'exited',
  'refund_requested',
  'refunded',
] as const;

/** The API's limits (support/service.ts faqValues). */
export const QUESTION_MAX = 300;
export const ANSWER_MAX = 2000;

export function faqProblem(input: { question: string; answer: string }) {
  const q = input.question.trim().length;
  const a = input.answer.trim().length;
  return { question: q < 3 || q > QUESTION_MAX, answer: a < 3 || a > ANSWER_MAX };
}

/** "Opening hours, closing time ," → ["opening hours", "closing time"] (as the API stores them). */
export const splitKeywords = (text: string): string[] => [
  ...new Set(
    text
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k !== ''),
  ),
];

export type FaqSave = { faqId: string | null; input: FaqInput };

/** Add (faqId null) or replace a platform FAQ: the PUT replaces it whole, so every field goes. */
export function useSaveFaq() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ faqId, input }: FaqSave): Promise<Faq> =>
      faqId === null
        ? unwrap(api.POST('/v1/admin/faqs', { body: input }))
        : unwrap(api.PUT('/v1/admin/faqs/{faqId}', { params: { path: { faqId } }, body: input })),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: FAQS_KEY });
    },
  });
}
