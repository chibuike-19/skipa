// Data and privacy (SD-Privacy; RB-04, RB-05, RB-07, NF-16, SD-05): shopper data requests, Skipa
// staff access to the store's data, the audit log by kind of action, and the store's exports. Head
// office only (the API's audit.read and data_requests.read), but for a manager's own exports.
import { unwrap, type Schema } from '@skipa/api-client';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type DataRequest = Schema<'DataRequest'>;
export type AccessEntry = Schema<'AdminAccessEntry'>;
export type AuditEntry = Schema<'AuditEntry'>;
export type StoreExport = Schema<'Export'>;

export const TABS = ['requests', 'access', 'audit', 'exports'] as const;
export type PrivacyTab = (typeof TABS)[number];

/** The audit log's filter: the API's action prefix for each kind (RB-04's list). */
export const AUDIT_KINDS = {
  refunds: 'refund.',
  switches: 'branch.switch',
  categories: 'category.',
  settings: 'settings.',
  catalogue: 'catalogue.',
  staff: 'staff.',
  branding: 'branding.',
  exports: 'export.',
} as const;
export type AuditKind = keyof typeof AUDIT_KINDS;

/** NF-16: a request is due 30 days after it arrived, so it arrived 30 days before it's due. */
export const DEADLINE_DAYS = 30;
const DAY_MS = 86_400_000;
export const receivedAt = (r: DataRequest): Date =>
  r.createdAt === undefined
    ? new Date(new Date(r.dueAt).getTime() - DEADLINE_DAYS * DAY_MS)
    : new Date(r.createdAt);
/** Whole days until due (negative when late). */
export const daysLeft = (r: DataRequest, now: Date): number =>
  Math.ceil((new Date(r.dueAt).getTime() - now.getTime()) / DAY_MS);
export const isOpen = (r: DataRequest) => r.status === 'received' || r.status === 'in_progress';

export const requestsQuery = () =>
  queryOptions({
    queryKey: ['store', 'privacy', 'requests'],
    queryFn: () => unwrap(api.GET('/v1/store/data-requests')),
    staleTime: 60_000,
  });

export const accessQuery = () =>
  infiniteQueryOptions({
    queryKey: ['store', 'privacy', 'access'],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/admin-access-log', {
          params: { query: pageParam === null ? {} : { cursor: pageParam } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 60_000,
  });

/** The store's exports (gap 61): head office every one, a manager their own; newest first. */
export const exportsListQuery = () =>
  infiniteQueryOptions({
    queryKey: ['store', 'exports', 'list'],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/exports', {
          params: { query: pageParam === null ? {} : { cursor: pageParam } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 30_000,
  });

export const auditQuery = (action: string | undefined) =>
  infiniteQueryOptions({
    queryKey: ['store', 'privacy', 'audit', action ?? 'all'],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/audit-log', {
          params: {
            query: {
              ...(action === undefined ? {} : { action }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 30_000,
  });

/** An audit entry's before or after value as a short line: "On", "₦25,000", "Exit checker". */
export function describeValue(
  value: unknown,
  naira: (kobo: number) => string,
  words: { on: string; off: string },
): string {
  if (value === null || value === undefined) return '—';
  if (typeof value !== 'object' || Array.isArray(value)) return plain(value, words);
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== null && v !== undefined && typeof v !== 'object',
  );
  if (entries.length === 0) return '—';
  return entries
    .map(([k, v]) => {
      const text = /Kobo$/.test(k) && typeof v === 'number' ? naira(v) : plain(v, words);
      return entries.length === 1 || k === 'status' ? text : `${humanise(k)}: ${text}`;
    })
    .join(' · ');
}

function plain(v: unknown, words: { on: string; off: string }): string {
  if (typeof v === 'boolean') return v ? words.on : words.off;
  if (typeof v === 'string') return humanise(v);
  return typeof v === 'number' ? v.toLocaleString('en-NG') : '—';
}

/** "exit_checker" → "Exit checker", "priceThresholdKobo" → "Price threshold". */
export function humanise(text: string): string {
  const words = text
    .replace(/Kobo$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
