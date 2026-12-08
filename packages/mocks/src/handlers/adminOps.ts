// Super admin · Errors and monitoring and Support (Admin-A09: ER-09, ER-11, 11.1, HP-02, HP-13), as
// apps/api monitoring/routes.ts and support/routes.ts answer them. Everyone signed in to the admin
// reads; the API keeps writing platform FAQs to `admin.config` (the mocks have one super admin).
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { storeAudit } from '../audit.ts';
import {
  errorsOverview,
  errorSummaries,
  latestEvent,
  resolveError,
  serviceHealth,
} from '../ops.ts';
import { getScenario } from '../scenarios.ts';
import { ORG, PLATFORM_FAQS, STAFF } from '../seed.ts';
import { storeFaqs, storeSupport, ticketMessages } from '../state.ts';
import { adminGate } from './admin.ts';
import { toStoreTicket } from './store.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};

/** support/service.ts DEFAULT_PAGE. */
const PAGE = 25;

const cursorOf = (index: number): string => btoa(String(index)).replace(/=+$/, '');
function indexOf(cursor: string | null): number | null {
  if (cursor === null || cursor === '') return 0;
  try {
    const n = Number(atob(cursor));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

async function savePlatformFaq(request: Request, id: string | null): Promise<Response> {
  const denied = adminGate(request);
  if (denied !== null) return denied;
  const body = await readJson<{
    question?: string;
    answer?: string;
    keywords?: string[];
    screens?: string[];
    orderStates?: string[];
    offerSupport?: boolean;
    active?: boolean;
    topic?: 'payment' | 'refund' | 'wrong_price' | 'exit' | 'app' | 'account' | 'other' | null;
  }>(request);
  if (body?.question === undefined || body.answer === undefined)
    return apiError('SYS-400', 'question and answer are required');
  const saved = storeFaqs.save(PLATFORM_FAQS, id, {
    ...body,
    question: body.question,
    answer: body.answer,
  });
  if (saved === 'not-found') return apiError('SYS-404', 'no such FAQ');
  if ('field' in saved)
    return apiError(
      'SYS-400',
      `${saved.field} is too short or too long`,
      {},
      { field: saved.field },
    );
  return json(saved, id === null ? 201 : 200);
}

/** The super admin's lists keep the shopper masked (RB-05). */
function adminTicket(t: Parameters<typeof toStoreTicket>[0]) {
  const ticket: Partial<ReturnType<typeof toStoreTicket>> = toStoreTicket(t);
  delete ticket.shopperLabel;
  return ticket;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH_MS = 30 * 24 * 3_600_000;

/** getSupportSummary: open and escalated now; the median first reply and the help chat, 30 days. */
function supportSummary() {
  const from = new Date(Date.now() - MONTH_MS);
  const empty = getScenario() === 'empty-states';
  const all = empty ? [] : storeSupport.all(null);
  const open = all.filter((t) => t.status !== 'resolved');
  const escalated = open.filter((t) => (storeSupport.get(t.id)?.meta.escalatedAt ?? null) !== null);
  const replies = all
    .filter((t) => Date.parse(t.createdAt) >= from.getTime())
    .map((t) => {
      const at = storeSupport.get(t.id)?.meta.firstRepliedAt ?? null;
      return at === null ? null : (Date.parse(at) - Date.parse(t.createdAt)) / 60_000;
    })
    .filter((m): m is number => m !== null && m >= 0)
    .sort((a, b) => a - b);
  const mid = Math.floor(replies.length / 2);
  const median =
    replies.length === 0
      ? null
      : Math.round(
          replies.length % 2 === 1
            ? (replies[mid] ?? 0)
            : ((replies[mid - 1] ?? 0) + (replies[mid] ?? 0)) / 2,
        );
  const faqs = empty ? [] : storeFaqs.everyone();
  const questions = faqs.reduce((n, f) => n + f.askedCount, 0);
  const rated = faqs.filter((f) => f.helpedPct !== null);
  const ratedAsked = rated.reduce((n, f) => n + f.askedCount, 0);
  return {
    from: from.toISOString(),
    open: open.length,
    escalated: escalated.length,
    medianFirstReplyMinutes: median,
    questions,
    chatbotSolvedPct:
      ratedAsked === 0
        ? null
        : Math.round(
            (rated.reduce((n, f) => n + f.askedCount * (f.helpedPct ?? 0), 0) / ratedAsked) * 10,
          ) / 10,
  };
}

const FAQ_BODY = {
  question: 'Can I pay with a transfer?',
  answer: 'Not yet. Pay by card or USSD in the app, or at the till.',
  keywords: ['transfer', 'bank transfer'],
  topic: 'payment' as const,
};

export const adminOpsMocks: MockDefinition[] = [
  mock(
    'listErrors',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const q = (k: string) => url.searchParams.get(k);
      const rows = errorSummaries(
        {
          from: q('from'),
          module: q('module'),
          organisationId: q('organisationId'),
          release: q('release'),
          browser: q('browser'),
        },
        { empty: getScenario() === 'empty-states' },
      );
      if ('field' in rows) return apiError('SYS-400', rows.message, {}, { field: rows.field });
      return json(rows);
    },
    [
      ADMIN,
      { ...ADMIN, query: { module: 'pay', from: new Date(Date.now() - 86_400_000).toISOString() } },
      { ...ADMIN, query: { organisationId: ORG.adunni, from: '2026-12-01' } },
      { ...ADMIN, query: { release: 'shopper@1.4.2' } },
      { ...ADMIN, query: { browser: 'Chrome 119' } },
      { ...ADMIN, query: { module: 'payments' } },
    ],
  ),

  mock(
    'getErrorsSummary',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const out = errorsOverview(url.searchParams.get('from'), {
        empty: getScenario() === 'empty-states',
      });
      if ('field' in out) return apiError('SYS-400', out.message, {}, { field: out.field });
      return json(out);
    },
    [ADMIN, { ...ADMIN, query: { from: '2026-12-01' } }, { ...ADMIN, query: { from: 'soon' } }],
  ),

  mock(
    'getLatestError',
    ({ request, params, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const org = url.searchParams.get('organisationId');
      if (org !== null && !UUID.test(org))
        return apiError('SYS-400', 'organisationId is an id', {}, { field: 'organisationId' });
      const event = latestEvent(params.code ?? '', org);
      if (event === null) return apiError('SYS-404', 'no event of this code');
      return json(event);
    },
    [
      { ...ADMIN, params: { code: 'PAY-007' } },
      { ...ADMIN, params: { code: 'SCAN-002' }, query: { organisationId: ORG.adunni } },
      { ...ADMIN, params: { code: 'NOPE-999' } },
    ],
  ),

  mock(
    'resolveError',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const code = params.code ?? '';
      const body = await readJson<{ release?: unknown; note?: unknown }>(request);
      const out = resolveError(code, body ?? {}, STAFF.admin.name);
      if (out === 'unknown') return apiError('SYS-404', 'no such error code');
      if ('field' in out) return apiError('SYS-400', out.message, {}, { field: out.field });
      storeAudit.recordPlatform({
        organisationId: null,
        actorName: STAFF.admin.name,
        actorRole: 'super_admin',
        action: 'error.resolve',
        targetType: 'error',
        targetId: code,
        branchId: null,
        before: null,
        after: { release: out.release },
        reason: out.note,
      });
      return json(latestEvent(code, null));
    },
    [
      { ...ADMIN, params: { code: 'PAY-007' }, body: { release: 'shopper@1.4.3', note: 'Retry' } },
      { ...ADMIN, params: { code: 'NOTIF-002' }, body: { release: 'api@1.4.3' } },
      { ...ADMIN, params: { code: 'NOPE-999' }, body: { release: 'api@1.4.3' } },
    ],
  ),

  mock(
    'getSupportSummary',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      return json(supportSummary());
    },
    [ADMIN],
  ),

  mock(
    'getAdminTicket',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const found = storeSupport.get(params.ticketId ?? '');
      if (found === undefined) return apiError('SYS-404', 'no such ticket');
      // HP-13: the whole thread, the store's internal notes included.
      return json({
        ticket: adminTicket(found.ticket),
        messages: structuredClone(ticketMessages(found.ticket.id) ?? []),
      } as never);
    },
    [
      { ...ADMIN, params: { ticketId: '0193a1f2-0000-7000-8000-0000000a7003' } },
      { ...ADMIN, params: { ticketId: '0193a1f2-ffff-7000-8000-0000000000ff' } },
    ],
  ),

  mock(
    'getServiceHealth',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      return json(serviceHealth());
    },
    [ADMIN],
  ),

  mock(
    'listAllTickets',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const flag = url.searchParams.get('escalated');
      if (flag !== null && flag !== 'true' && flag !== 'false')
        return apiError('SYS-400', 'escalated is true or false', {}, { field: 'escalated' });
      const start = indexOf(url.searchParams.get('cursor'));
      if (start === null) return apiError('SYS-400', 'bad cursor', {}, { field: 'cursor' });
      const all =
        getScenario() === 'empty-states'
          ? []
          : storeSupport.all(flag === null ? null : flag === 'true');
      const page = all.slice(start, start + PAGE);
      return json({
        // The store's label stays in store views; the super admin's lists stay masked (RB-05).
        data: page.map(adminTicket),
        nextCursor: start + PAGE < all.length ? cursorOf(start + PAGE) : null,
      } as never);
    },
    [ADMIN, { ...ADMIN, query: { escalated: 'true' } }, { ...ADMIN, query: { escalated: 'no' } }],
  ),

  mock(
    'listPlatformFaqs',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      return json(storeFaqs.list(PLATFORM_FAQS));
    },
    [ADMIN],
  ),

  mock('createPlatformFaq', ({ request }) => savePlatformFaq(request, null), [
    { ...ADMIN, body: FAQ_BODY },
    { ...ADMIN, body: { question: 'Hi', answer: 'No' } },
  ]),

  mock('updatePlatformFaq', ({ request, params }) => savePlatformFaq(request, params.faqId ?? ''), [
    {
      ...ADMIN,
      params: { faqId: '0193a1f2-9999-7000-8000-000000000004' },
      body: { ...FAQ_BODY, active: false },
    },
    { ...ADMIN, params: { faqId: '0193a1f2-9999-7000-8000-0000000000ff' }, body: FAQ_BODY },
  ]),
];
