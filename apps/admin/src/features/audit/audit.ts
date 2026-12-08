// Audit log (Admin-A10, SA-Audit; RB-04, SA-07): every privileged action by anyone, newest first,
// filtered by period, store and kind of action (the API's action prefix), and exported through the
// API so the export is itself in the log. Skipa team rows are highlighted.
import { idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { addWatDays, watDate } from '@skipa/domain/time';
import { infiniteQueryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';
import { watDay, watTime } from '../../lib/format.ts';

export type AuditEntry = Schema<'AuditEntry'>;
export type Export = Schema<'Export'>;

export const AUDIT_PERIODS = ['today', 'week', 'month', 'all'] as const;
export type AuditPeriod = (typeof AUDIT_PERIODS)[number];
export const isAuditPeriod = (v: unknown): v is AuditPeriod =>
  typeof v === 'string' && (AUDIT_PERIODS as readonly string[]).includes(v);

/** Kinds of action: the API's prefixes (apps/api audit writers). */
export const AUDIT_KINDS = {
  flags: 'feature_flag.',
  settings: 'platform_settings.',
  templates: 'notifications.',
  viewAs: 'admin.view_as',
  stores: 'organisation.',
  refunds: 'refund.',
  switches: 'branch.switch',
  shoppers: 'shopper.',
  staff: 'staff.',
  catalogue: 'catalogue.',
  exports: 'export.',
  branding: 'branding.',
  loyalty: 'loyalty.',
} as const;
export type AuditKind = keyof typeof AUDIT_KINDS;
export const isAuditKind = (v: unknown): v is AuditKind =>
  typeof v === 'string' && v in AUDIT_KINDS;

/** WAT dates for a period, `to` inclusive (all: no dates). */
export function auditRange(period: AuditPeriod, now: Date): { from?: string; to?: string } {
  const today = watDate(now);
  switch (period) {
    case 'today':
      return { from: today, to: today };
    case 'week':
      return { from: addWatDays(today, -6), to: today };
    case 'month':
      return { from: addWatDays(today, -29), to: today };
    case 'all':
      return {};
  }
}

export interface AuditFilter {
  period: AuditPeriod;
  organisationId: string | null;
  kind: AuditKind | null;
  /** Free text over action, reason, who, store and target type, or a target id exactly. */
  q?: string;
}

const query = (f: AuditFilter, now: Date) => ({
  ...auditRange(f.period, now),
  ...(f.organisationId === null ? {} : { organisationId: f.organisationId }),
  ...(f.kind === null ? {} : { action: AUDIT_KINDS[f.kind] }),
  ...(f.q === undefined || f.q === '' ? {} : { q: f.q }),
});

export const auditQuery = (f: AuditFilter) =>
  infiniteQueryOptions({
    queryKey: ['admin', 'audit', f] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/admin/audit-log', {
          params: {
            query: {
              ...query(f, new Date()),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? null,
    staleTime: 30_000,
  });

export const isSkipaTeam = (e: AuditEntry) =>
  e.actorRole === 'super_admin' || e.actorRole === 'support_agent';

/** "exit_checker" → "Exit checker", "priceThresholdKobo" → "Price threshold". */
export function humanise(text: string): string {
  const words = text
    .replace(/Kobo$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

const scalars = (value: unknown): [string, unknown][] =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value as Record<string, unknown>).filter(
        ([k, v]) =>
          v !== null &&
          v !== undefined &&
          typeof v !== 'object' &&
          k !== 'key' &&
          // Ids mean nothing to a reader; the row says what was changed.
          !(typeof v === 'string' && UUID.test(v)),
      )
    : [];

/**
 * An entry's before and after as short lines: "On → Off", "₦20,000 → ₦25,000", or labelled when
 * more than one thing is named ("Enabled: Off → Enabled: On · Percent: 50"), the same on both sides.
 */
export function describeChange(
  before: unknown,
  after: unknown,
  naira: (kobo: number) => string,
  words: { on: string; off: string },
  /** Name every value, even alone: a settings change says which setting. */
  alwaysName = false,
): { before: string | null; after: string } {
  const keys = new Set([...scalars(before), ...scalars(after)].map(([k]) => k));
  const line = (value: unknown): string => {
    if (value === null || value === undefined) return '—';
    if (typeof value !== 'object' || Array.isArray(value)) return plain(value, words);
    const entries = scalars(value);
    if (entries.length === 0) return '—';
    return entries
      .map(([k, v]) => {
        const text = /Kobo$/.test(k) && typeof v === 'number' ? naira(v) : plain(v, words);
        // A time alone says nothing ("Expires at: …"), so it is always named.
        const named = alwaysName || keys.size > 1 || (typeof v === 'string' && INSTANT.test(v));
        return !named || k === 'status' ? text : `${humanise(k)}: ${text}`;
      })
      .join(' · ');
  };
  return {
    before: before === null || before === undefined ? null : line(before),
    after: line(after),
  };
}

function plain(v: unknown, words: { on: string; off: string }): string {
  if (typeof v === 'boolean') return v ? words.on : words.off;
  if (typeof v === 'string' && INSTANT.test(v)) {
    const d = new Date(v);
    return `${watDay(d)}, ${watTime(d)}`;
  }
  if (typeof v === 'string') return humanise(v);
  return typeof v === 'number' ? v.toLocaleString('en-NG') : '—';
}

/** What an entry is about, when its before or after names it (a flag's or template's key). */
export function subjectOf(e: AuditEntry): string | null {
  for (const side of [e.after, e.before]) {
    const key = (side as Record<string, unknown> | null | undefined)?.key;
    if (typeof key === 'string') return key;
  }
  return null;
}

// ---------- the logged export (SA-07) ----------

const settled = (e: Export) =>
  e.status === 'ready' || e.status === 'failed' || e.status === 'expired';
const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Ask the API for the log as CSV with the page's filters, follow it while it's built, then download
 * it through the API client (session cookie; an expired link is an error, not a page of JSON).
 */
export function useAuditExport() {
  const key = useRef(crypto.randomUUID());
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (f: AuditFilter): Promise<{ rows: number; name: string }> => {
      let job = await unwrap(
        api.POST('/v1/admin/exports', {
          params: { header: idempotencyHeader(key.current) },
          body: {
            dataset: 'audit_log',
            format: 'csv',
            filters: {
              ...auditRange(f.period, new Date()),
              ...(f.organisationId === null ? {} : { organisationId: f.organisationId }),
            } as Record<string, never>,
          },
        }),
      );
      for (let i = 0; i < 60 && !settled(job); i += 1) {
        await wait(1_000);
        job = await unwrap(
          api.GET('/v1/admin/exports/{exportId}', { params: { path: { exportId: job.id } } }),
        );
      }
      if (job.status !== 'ready') throw new ExportFailed(job.status);
      let disposition = '';
      const blob = await unwrap(
        api
          .GET('/v1/exports/{exportId}/download', {
            params: { path: { exportId: job.id } },
            parseAs: 'blob',
          })
          .then((result) => {
            disposition = result.response.headers.get('content-disposition') ?? '';
            return result;
          }),
      );
      const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'skipa-audit-log.csv';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return { rows: job.rowCount ?? 0, name };
    },
    onSettled: () => {
      key.current = crypto.randomUUID();
      // The export is itself in the log.
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });
}

export class ExportFailed extends Error {
  readonly status: Export['status'];
  constructor(status: Export['status']) {
    super(`export ${status}`);
    this.status = status;
  }
}
