// Money for the super admin (Admin-A07): every store's chargebacks (PY-09), each store's
// reconciliation day (11.1, PO-07), the monthly fee (SA-08, D-24), Skipa's chargeback reserve
// (AD-09, CS-04) and what stores owe for lost chargebacks (8.4). Read with `admin.read`; sending
// evidence again and reserve entries need `admin.billing`.
import { idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { previousMonth } from '@skipa/domain/recon';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';
import type { Status } from '@skipa/ui';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';

export type Dispute = Schema<'Dispute'>;
export type DisputeStatus = Dispute['status'];
export type ReconDay = Schema<'ReconDay'>;
export type BillingStatement = Schema<'BillingStatement'>;
export type Reserve = Schema<'ReserveSummary'>;
export type ReserveEntry = Reserve['entries'][number];
export type ReserveEntryType = Schema<'ReserveEntryCreate'>['entryType'];
export type Receivable = Schema<'Receivable'>;
export type ReceivableItem = NonNullable<Receivable['items']>[number];
export type AdminRefund = Schema<'Refund'>;
export type ReconItem = Schema<'ReconItem'>;

/** Pages of 25 read at most: 250 chargebacks is far beyond the pilot. */
const MAX_PAGES = 10;

/** Every chargeback across every store, newest first (all pages). */
export const disputesQuery = queryOptions({
  queryKey: ['admin', 'disputes'] as const,
  queryFn: async () => {
    const all: Dispute[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res: Schema<'PageDispute'> = await unwrap(
        api.GET('/v1/admin/disputes', {
          params: { query: cursor === null ? {} : { cursor } },
        }),
      );
      all.push(...res.data);
      cursor = res.nextCursor ?? null;
      if (cursor === null) break;
    }
    return all;
  },
  staleTime: 15_000,
  refetchInterval: 60_000,
});

/** Every store's refunds, newest first (all pages; 8.4: who pays on each). */
export const adminRefundsQuery = queryOptions({
  queryKey: ['admin', 'refunds'] as const,
  queryFn: async () => {
    const all: AdminRefund[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res: Schema<'PageRefund'> = await unwrap(
        api.GET('/v1/admin/refunds', {
          params: { query: cursor === null ? {} : { cursor } },
        }),
      );
      all.push(...res.data);
      cursor = res.nextCursor ?? null;
      if (cursor === null) break;
    }
    return all;
  },
  staleTime: 15_000,
  refetchInterval: 60_000,
});

/** A chargeback whose automatic evidence upload failed and hasn't gone since: "Upload failed × 3". */
export const uploadFailed = (d: Dispute): boolean =>
  (d.evidenceSubmittedAt ?? null) === null && (d.evidenceLastError ?? null) !== null;

export const DISPUTE_TABS = ['all', 'open', 'bank', 'decided'] as const;
export type DisputeTab = (typeof DISPUTE_TABS)[number];

const TAB_STATUSES: Record<Exclude<DisputeTab, 'all'>, readonly DisputeStatus[]> = {
  open: ['open'],
  bank: ['evidence_submitted', 'awaiting_bank'],
  decided: ['won', 'lost', 'accepted'],
};

export const inTab = (d: Dispute, tab: DisputeTab): boolean =>
  tab === 'all' || TAB_STATUSES[tab].includes(d.status);

/** Open, evidence never sent: what "Send evidence again" is for (the API answers 409 otherwise). */
export const canResend = (d: Dispute): boolean =>
  d.status === 'open' && (d.evidenceSubmittedAt ?? null) === null;

const HOUR = 3_600_000;

/** An open chargeback whose answer is due within a day (PY-09: critical 8 h before). */
export const dueSoon = (d: Dispute, now: Date): boolean =>
  d.status === 'open' && Date.parse(d.dueAt) - now.getTime() < 24 * HOUR;

export const DISPUTE_CHIP: Record<DisputeStatus, Status> = {
  open: 'disputed',
  evidence_submitted: 'in-review',
  awaiting_bank: 'in-review',
  won: 'chargeback-won',
  lost: 'chargeback-lost',
  accepted: 'chargeback-lost',
};

/** Figures over the last 90 days for the tiles (by due date: the API gives no decision date). */
export function disputeFigures(all: readonly Dispute[], now: Date) {
  const since = now.getTime() - 90 * 24 * HOUR;
  const open = all.filter((d) => d.status === 'open');
  const bank = all.filter((d) => TAB_STATUSES.bank.includes(d.status));
  const decided = all.filter(
    (d) => TAB_STATUSES.decided.includes(d.status) && Date.parse(d.dueAt) >= since,
  );
  const won = decided.filter((d) => d.status === 'won');
  const skipa = decided.filter((d) => d.status !== 'won' && d.liability === 'skipa');
  return {
    open: open.length,
    dueSoon: open.filter((d) => dueSoon(d, now)).length,
    bank: bank.length,
    bankKobo: bank.reduce((n, d) => n + d.amountKobo, 0),
    won: won.length,
    decided: decided.length,
    keptKobo: won.reduce((n, d) => n + d.amountKobo, 0),
    skipaKobo: skipa.reduce((n, d) => n + d.amountKobo, 0),
    skipaCount: skipa.length,
  };
}

function useRefresh(...keys: (readonly string[])[]) {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
  };
}

/**
 * Send a chargeback's evidence again (when the automatic upload failed). One Idempotency-Key per
 * chargeback for as long as the page is open, so a double tap or a retry queues it once.
 */
export function useResendEvidence() {
  const refresh = useRefresh(['admin', 'disputes'], ['admin', 'overview'], ['admin', 'alerts']);
  const keys = useRef(new Map<string, string>());
  return useMutation({
    mutationFn: (disputeId: string) => {
      let key = keys.current.get(disputeId);
      if (key === undefined) {
        key = crypto.randomUUID();
        keys.current.set(disputeId, key);
      }
      return unwrap(
        api.POST('/v1/admin/disputes/{disputeId}/evidence', {
          params: { path: { disputeId }, header: idempotencyHeader(key) },
        }),
      );
    },
    onSettled: refresh,
  });
}

// ---- reconciliation ------------------------------------------------------------------------------

/** The last `n` WAT days the match has run for, oldest first, ending yesterday. */
export function reconDays(now: Date, n = 7): WatDate[] {
  const yesterday = addWatDays(watDate(now), -1);
  return Array.from({ length: n }, (_, i) => addWatDays(yesterday, i - (n - 1)));
}

export const reconDayQuery = (date: WatDate) =>
  queryOptions({
    queryKey: ['admin', 'recon', date] as const,
    queryFn: () => unwrap(api.GET('/v1/admin/reconciliation', { params: { query: { date } } })),
    staleTime: 60_000,
  });

export type CellKind = 'matched' | 'mismatch' | 'resolved' | 'awaiting' | 'none';

export const cellKind = (day: ReconDay | undefined): CellKind =>
  day === undefined ? 'none' : day.status === 'awaiting_payout' ? 'awaiting' : day.status;

/** Share of orders matched over the days given: "99.4"; null without orders. */
export function matchedPct(days: readonly ReconDay[]): string | null {
  const receipts = days.reduce((n, d) => n + d.receipts, 0);
  if (receipts === 0) return null;
  const unmatched = days.reduce((n, d) => n + d.unmatched, 0);
  const pct = ((receipts - unmatched) / receipts) * 100;
  return pct.toLocaleString('en-NG', { maximumFractionDigits: 1 });
}

/** Every store's unmatched items still open, newest day first (all pages). */
export const reconItemsQuery = queryOptions({
  queryKey: ['admin', 'recon', 'items'] as const,
  queryFn: async () => {
    const all: ReconItem[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res: Schema<'PageReconItem'> = await unwrap(
        api.GET('/v1/admin/reconciliation/items', {
          params: { query: cursor === null ? { status: 'open' } : { status: 'open', cursor } },
        }),
      );
      all.push(...res.data);
      cursor = res.nextCursor ?? null;
      if (cursor === null) break;
    }
    return all;
  },
  staleTime: 60_000,
});

/** "Run again now": queue the match for a day that has ended, for every store (super admin). */
export function useRunRecon() {
  const refresh = useRefresh(['admin', 'recon']);
  return useMutation({
    mutationFn: (date: WatDate) =>
      unwrap(api.POST('/v1/admin/reconciliation/run', { body: { date } })),
    onSuccess: refresh,
  });
}

// ---- billing -------------------------------------------------------------------------------------

/** The 12 months before this one, newest first, as their first days ('2026-11-01'). */
export function billingMonths(now: Date): WatDate[] {
  const out: WatDate[] = [];
  let month = previousMonth(watDate(now));
  for (let i = 0; i < 12; i += 1) {
    out.push(month);
    month = previousMonth(month);
  }
  return out;
}

/** A `month` search value ('2026-11' or '2026-11-01', as alert links have it) → its first day. */
export function monthOf(value: unknown): WatDate | null {
  if (typeof value !== 'string') return null;
  const text = /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value;
  return /^\d{4}-(0[1-9]|1[0-2])-01$/.test(text) ? (text as WatDate) : null;
}

export const billingQuery = (month: WatDate) =>
  queryOptions({
    queryKey: ['admin', 'billing', month] as const,
    queryFn: () =>
      unwrap(api.GET('/v1/admin/billing', { params: { query: { month: month.slice(0, 7) } } })),
    staleTime: 60_000,
  });

export const BILLING_CHIP: Record<BillingStatement['status'], Status> = {
  matched: 'deducted',
  mismatch: 'mismatch',
  pilot_no_fee: 'pilot',
};

// ---- reserve and receivables ---------------------------------------------------------------------

export const reserveQuery = queryOptions({
  queryKey: ['admin', 'reserve'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/chargeback-reserve')),
  staleTime: 15_000,
});

export const receivablesQuery = queryOptions({
  queryKey: ['admin', 'receivables'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/receivables')),
  staleTime: 15_000,
});

/** Each entry with the balance just after it (entries come newest first). */
export function withRunningBalance(reserve: Reserve): (ReserveEntry & { balanceAfter: number })[] {
  let balance = reserve.balanceKobo;
  return reserve.entries.map((e) => {
    const row = { ...e, balanceAfter: balance };
    balance -= e.amountKobo;
    return row;
  });
}

/**
 * Naira typed by a person → kobo: "200,000", "₦4,500.50", "-1,200" (adjustments only). Null when it
 * isn't an amount.
 */
export function koboOf(text: string, allowNegative: boolean): number | null {
  const clean = text.replace(/[₦,\s]/g, '');
  const match = /^(-)?(\d{1,12})(?:\.(\d{1,2}))?$/.exec(clean);
  if (match === null) return null;
  if (match[1] !== undefined && !allowNegative) return null;
  const kobo = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] === undefined ? kobo : -kobo;
}

/** Record what a store paid back of what it owes (a new receivable_payment entry, audited). */
export function useRecordReceivablePayment() {
  const refresh = useRefresh(['admin', 'receivables'], ['admin', 'reserve'], ['admin', 'overview']);
  return useMutation({
    mutationFn: (input: { organisationId: string; amountKobo: number; reason: string }) =>
      unwrap(
        api.POST('/v1/admin/receivables/{organisationId}/payments', {
          params: { path: { organisationId: input.organisationId } },
          body: { amountKobo: input.amountKobo, reason: input.reason },
        }),
      ),
    onSettled: refresh,
  });
}

export function useAddReserveEntry() {
  const queryClient = useQueryClient();
  const refresh = useRefresh(['admin', 'overview'], ['admin', 'alerts']);
  return useMutation({
    mutationFn: (body: Schema<'ReserveEntryCreate'>) =>
      unwrap(api.POST('/v1/admin/chargeback-reserve/entries', { body })),
    onSuccess: (summary) => {
      queryClient.setQueryData(reserveQuery.queryKey, summary);
      refresh();
    },
  });
}
