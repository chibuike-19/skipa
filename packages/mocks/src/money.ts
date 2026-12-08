// Super admin money (F6, Admin-A07), following apps/api disputes/service.ts and recon/service.ts:
// every store's chargebacks (PY-09), the chargeback reserve and its ledger (AD-09, CS-04), what
// stores owe for lost chargebacks (8.4), each store's reconciliation day (11.1, PO-07) and the
// monthly fee statements (SA-08).
//
// Adunni Mart's chargebacks are the store dashboard's (state.disputes) and its reconciliation days
// are the store's own (recon.ts), so a change in one app shows in the other. The other stores'
// figures are seeded here: Harbour Grocers (paid, 2%) has a chargeback whose evidence upload
// failed, due in 6 hours (canvas SA-Refunds), and one lost; Bode's has one accepted and one
// with the bank; Eko Fresh Market is still onboarding and has no days.
import { reserveEntryProblem, type DisputeStatus } from '@skipa/domain/disputes';
import { billingStatus, previousMonth } from '@skipa/domain/recon';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';

import { recon } from './recon.ts';
import { ORG, type SeedDispute } from './seed.ts';

export const BODES = '0193a1f2-0000-7000-8000-00000000000c';
export const EKO = '0193a1f2-0000-7000-8000-00000000000d';

type Dispute = SeedDispute['dispute'];

const id = (prefix: string, n: number) =>
  `0193a1f2-${prefix}-7000-8000-${String(n).padStart(12, '0')}`;
const hoursFromNow = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();

// ---- chargebacks ---------------------------------------------------------------------------------

interface PlatformDispute {
  organisationId: string;
  dispute: Dispute;
  createdAt: string;
}

function seedPlatformDisputes(): PlatformDispute[] {
  const d = (
    n: number,
    organisationId: string,
    createdHoursAgo: number,
    dispute: Omit<Dispute, 'id' | 'orderId' | 'createdAt'>,
  ): PlatformDispute => ({
    organisationId,
    createdAt: hoursFromNow(-createdHoursAgo),
    dispute: {
      id: id('d1d1', n),
      orderId: id('e1e1', n),
      createdAt: hoursFromNow(-createdHoursAgo),
      ...dispute,
    },
  });
  return [
    d(1, ORG.harbour, 10, {
      orderNumber: 'SKP-VI-00912',
      amountKobo: 4_620_000,
      status: 'open',
      dueAt: hoursFromNow(6),
      evidenceSubmittedAt: null,
      liability: 'store',
      category: 'Goods not received',
    }),
    d(2, BODES, 30, {
      orderNumber: 'SKP-SU-00391',
      amountKobo: 1_560_000,
      status: 'awaiting_bank',
      dueAt: hoursFromNow(5 * 24),
      evidenceSubmittedAt: hoursFromNow(-29),
      liability: 'store',
      category: 'Fraudulent transaction',
    }),
    d(3, ORG.harbour, 16 * 24, {
      orderNumber: 'SKP-VI-00744',
      amountKobo: 1_850_000,
      status: 'lost',
      dueAt: hoursFromNow(-9 * 24),
      evidenceSubmittedAt: hoursFromNow(-16 * 24),
      liability: 'store',
      category: 'Goods not received',
    }),
    d(4, BODES, 25 * 24, {
      orderNumber: 'SKP-SU-00377',
      amountKobo: 980_000,
      status: 'accepted',
      dueAt: hoursFromNow(-24 * 24),
      evidenceSubmittedAt: null,
      liability: 'store',
      category: 'Duplicate charge',
    }),
  ];
}

const RESERVE_LOW_WATER_KOBO = 10_000_000;

interface ReserveEntry {
  id: string;
  entryType: string;
  amountKobo: number;
  note: string;
  createdAt: string;
}

/** The ledger, oldest first: an opening top-up, then one debit for each lost chargeback. */
function seedReserve(): ReserveEntry[] {
  const e = (n: number, daysAgo: number, entryType: string, amountKobo: number, note: string) => ({
    id: id('7e7e', n),
    entryType,
    amountKobo,
    note,
    createdAt: hoursFromNow(-daysAgo * 24),
  });
  return [
    e(1, 60, 'top_up', 50_000_000, 'Opening reserve from Skipa’s operating account'),
    e(2, 22, 'chargeback_debit', -740_000, 'chargeback lost on SKP-IK-01877'),
    e(3, 22, 'chargeback_debit', -980_000, 'chargeback accepted on SKP-SU-00377'),
    e(4, 9, 'chargeback_debit', -1_850_000, 'chargeback lost on SKP-VI-00744'),
    e(5, 5, 'recovery_credit', 980_000, 'Bode’s paid SKP-SU-00377 back by transfer'),
  ];
}

interface Receivable {
  organisationId: string;
  storeName: string;
  /** chargeback_receivable rows (positive) and receivable_payment rows (negative). */
  movements: number[];
}

function seedReceivables(): Receivable[] {
  return [
    { organisationId: ORG.harbour, storeName: 'Harbour Grocers', movements: [1_850_000] },
    { organisationId: BODES, storeName: 'Bode’s Supermarket', movements: [980_000, -980_000] },
  ];
}

const money = {
  disputes: [] as PlatformDispute[],
  reserve: [] as ReserveEntry[],
  receivables: [] as Receivable[],
  entrySeq: 100,
};

export function resetMoney(): void {
  money.disputes = seedPlatformDisputes();
  money.reserve = seedReserve();
  money.receivables = seedReceivables();
  money.entrySeq = 100;
}
resetMoney();

const STATUSES = new Set<DisputeStatus>([
  'open',
  'evidence_submitted',
  'awaiting_bank',
  'won',
  'lost',
  'accepted',
]);

export const PAGE = 25;

/**
 * listDisputes: every store's chargebacks, newest first, 25 a page. `storeDisputes` are Adunni
 * Mart's from the store dashboard's state (they have no creation time there: the due date stands
 * in, a week before it). Unknown statuses are refused as the API does.
 */
export function platformDisputes(
  storeDisputes: readonly Dispute[],
  query: { status: string | null; cursor: string | null },
): { data: Dispute[]; nextCursor: string | null } | 'bad-status' | 'bad-cursor' {
  const statuses =
    query.status === null || query.status === ''
      ? null
      : query.status.split(',').map((s) => s.trim());
  if (statuses?.some((s) => !STATUSES.has(s as DisputeStatus))) return 'bad-status';
  const all = [
    ...money.disputes.map((d) => ({ dispute: d.dispute, at: d.createdAt })),
    ...storeDisputes.map((d) => ({
      dispute: d,
      at: new Date(Date.parse(d.dueAt) - 7 * 86_400_000).toISOString(),
    })),
  ]
    .filter((d) => statuses === null || statuses.includes(d.dispute.status))
    .sort(
      (a, b) => Date.parse(b.at) - Date.parse(a.at) || b.dispute.id.localeCompare(a.dispute.id),
    );
  let start = 0;
  if (query.cursor !== null) {
    const at = all.findIndex((d) => d.dispute.id === query.cursor);
    if (at < 0) return 'bad-cursor';
    start = at + 1;
  }
  const page = all.slice(start, start + PAGE);
  return {
    data: page.map((d) => ({ ...d.dispute })),
    nextCursor: all.length > start + PAGE ? (page.at(-1)?.dispute.id ?? null) : null,
  };
}

/**
 * resubmitEvidence: only an open chargeback whose evidence was never sent (SYS-409 otherwise). The
 * API queues the job and answers with the dispute as it stands (still open); the mock's job runs
 * at once, so the next read shows the evidence sent.
 */
export function resubmitEvidence(
  disputeId: string,
  storeDispute: Dispute | undefined,
): Dispute | 'not-found' | 'conflict' {
  const found = money.disputes.find((d) => d.dispute.id === disputeId)?.dispute ?? storeDispute;
  if (found === undefined) return 'not-found';
  if (found.status !== 'open' || found.evidenceSubmittedAt !== null) return 'conflict';
  const before = { ...found };
  found.status = 'evidence_submitted';
  found.evidenceSubmittedAt = new Date().toISOString();
  return before;
}

/** getReserve: the balance, the low-water mark and the 50 newest entries. */
export function reserveSummary() {
  return {
    balanceKobo: money.reserve.reduce((n, e) => n + e.amountKobo, 0),
    lowWaterMarkKobo: RESERVE_LOW_WATER_KOBO,
    entries: [...money.reserve]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 50)
      .map((e) => ({ ...e })),
  };
}

const ENTRY_TYPES = new Set(['top_up', 'recovery_credit', 'adjustment']);

/** addReserveEntry, with the API's checks: a type, a note of 5+ characters, a sensible amount. */
export function addReserveEntry(input: {
  entryType?: unknown;
  amountKobo?: unknown;
  note?: unknown;
}): { field: string; message: string } | null {
  const entryType = input.entryType;
  if (typeof entryType !== 'string' || !ENTRY_TYPES.has(entryType))
    return { field: 'entryType', message: 'top_up, recovery_credit or adjustment' };
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length < 5) return { field: 'note', message: 'say what the entry is for' };
  const amount = typeof input.amountKobo === 'number' ? input.amountKobo : Number.NaN;
  const problem = reserveEntryProblem(
    entryType as 'top_up' | 'recovery_credit' | 'adjustment',
    amount,
  );
  if (problem !== null)
    return {
      field: 'amountKobo',
      message: problem === 'must_be_positive' ? 'amount must be positive' : 'amount cannot be zero',
    };
  money.entrySeq += 1;
  money.reserve.push({
    id: id('7e7e', money.entrySeq),
    entryType,
    amountKobo: amount,
    note,
    createdAt: new Date().toISOString(),
  });
  return null;
}

/** listReceivables: stores whose balance isn't zero, largest first. */
export function receivables() {
  return money.receivables
    .map((r) => ({
      organisationId: r.organisationId,
      storeName: r.storeName,
      balanceKobo: r.movements.reduce((n, m) => n + m, 0),
      openItems: r.movements.filter((m) => m > 0).length,
    }))
    .filter((r) => r.balanceKobo !== 0)
    .sort((a, b) => b.balanceKobo - a.balanceKobo);
}

// ---- reconciliation ------------------------------------------------------------------------------

export interface PlatformReconDay {
  date: WatDate;
  organisationId: string;
  storeName: string;
  receipts: number;
  salesKobo: number;
  posSalesKobo: number;
  payoutKobo: number | null;
  unmatched: number;
  status: 'matched' | 'mismatch' | 'awaiting_payout' | 'resolved';
}

/** recon/service.ts platformDays: the status from the day's items and payout report. */
function statusOf(
  open: number,
  all: number,
  report: 'tied' | 'mismatch' | 'awaiting_payout' | null,
): PlatformReconDay['status'] {
  if (open > 0) return 'mismatch';
  if (all > 0) return 'resolved';
  return report === 'tied' ? 'matched' : 'awaiting_payout';
}

/**
 * listPlatformRecon for one WAT day: a row for every store with sales that day. Today has no rows
 * yet (the match runs overnight); the default is yesterday.
 */
export function platformReconDay(date: WatDate): PlatformReconDay[] {
  const today = watDate(new Date());
  if (date >= today) return [];
  const back = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  const rows: PlatformReconDay[] = [];

  // Adunni Mart: the store dashboard's own days, items and payout reports.
  const days = recon.days().filter((d) => d.date === date);
  if (days.length > 0) {
    const items = recon
      .items()
      .filter((i) => i.organisationId === ORG.adunni && i.businessDate === date);
    const report = recon.payout(date);
    const open = items.filter((i) => i.status === 'open').length;
    rows.push({
      date,
      organisationId: ORG.adunni,
      storeName: 'Adunni Mart',
      receipts: days.reduce((n, d) => n + d.receipts, 0),
      salesKobo: days.reduce((n, d) => n + d.salesKobo, 0),
      posSalesKobo: days.reduce((n, d) => n + d.posSalesKobo, 0),
      payoutKobo:
        report !== undefined && report.status !== 'awaiting_payout' ? report.payoutKobo : null,
      unmatched: open,
      status: statusOf(open, items.length, report?.status ?? null),
    });
  }

  // Harbour Grocers and Bode's: a fortnight of seeded days.
  if (back <= 14) {
    const seeded = (
      organisationId: string,
      storeName: string,
      base: number,
      avgKobo: number,
      missing: { daysBack: number; kobo: number } | null,
    ) => {
      const receipts = base + ((back * 5) % 17);
      const salesKobo = receipts * avgKobo + ((back * 1_250_00) % 1_000_00);
      const short = missing?.daysBack === back ? missing.kobo : 0;
      const report = back === 1 ? 'awaiting_payout' : 'tied';
      const fees = Math.min(Math.round(salesKobo * 0.015) + receipts * 10_000, receipts * 200_000);
      rows.push({
        date,
        organisationId,
        storeName,
        receipts,
        salesKobo,
        posSalesKobo: salesKobo - short,
        payoutKobo: report === 'tied' ? salesKobo - fees : null,
        unmatched: short > 0 ? 1 : 0,
        status: statusOf(short > 0 ? 1 : 0, short > 0 ? 1 : 0, report),
      });
    };
    seeded(ORG.harbour, 'Harbour Grocers', 95, 18_200_00, null);
    // Bode's 20 Nov file missed one sale (canvas SA-Recon): five days back, still open.
    seeded(BODES, 'Bode’s Supermarket', 40, 10_700_00, { daysBack: 5, kobo: 265_000 });
  }
  return rows;
}

// ---- billing -------------------------------------------------------------------------------------

/** listBilling for the month starting `first`: none yet for this month or later. */
export function billingMonth(first: WatDate) {
  const thisMonth = `${watDate(new Date()).slice(0, 7)}-01`;
  if (first >= thisMonth) return [];
  const monthsBack =
    (Number(thisMonth.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
    Number(thisMonth.slice(5, 7)) -
    Number(first.slice(5, 7));
  if (monthsBack > 12) return [];
  const pilot = (organisationId: string, storeName: string, settledSalesKobo: number) => ({
    organisationId,
    storeName,
    month: first,
    settledSalesKobo,
    feeRateBps: 0,
    feeExpectedKobo: 0,
    feeSplitByPaystackKobo: 0,
    status: billingStatus({ feeExpectedKobo: 0, feeSplitKobo: 0, transactions: 0, paymentsOff: 0 }),
  });
  // Harbour Grocers: 2% of settled sales, taken by the Paystack split. Two months back one
  // payment's share was ₦1,280 short (canvas: a RECON-005 alert).
  const harbourSales = 2_171_400_000 - (monthsBack - 1) * 61_250_000;
  const feeExpectedKobo = Math.round((harbourSales * 200) / 10_000);
  const off = monthsBack === 2 ? 128_000 : 0;
  const transactions = 2_400;
  return [
    {
      organisationId: ORG.harbour,
      storeName: 'Harbour Grocers',
      month: first,
      settledSalesKobo: harbourSales,
      feeRateBps: 200,
      feeExpectedKobo,
      feeSplitByPaystackKobo: feeExpectedKobo - off,
      status: billingStatus({
        feeExpectedKobo,
        feeSplitKobo: feeExpectedKobo - off,
        transactions,
        paymentsOff: off > 0 ? 1 : 0,
      }),
    },
    pilot(ORG.adunni, 'Adunni Mart', 3_820_650_000 - (monthsBack - 1) * 90_000_000),
    pilot(BODES, 'Bode’s Supermarket', 1_290_480_000 - (monthsBack - 1) * 30_000_000),
  ];
}

/** The month a `month` query names ('2026-11' or '2026-11-01'); undefined when it is not one. */
export function monthParam(month: string | null): WatDate | undefined {
  if (month === null || month === '') return previousMonth(watDate(new Date()));
  const text = /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : month;
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(text)) return undefined;
  return text as WatDate;
}

/** A `date` query: a real calendar day; yesterday (WAT) when absent. */
export function dateParam(date: string | null): WatDate | undefined {
  if (date === null || date === '') return addWatDays(watDate(new Date()), -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date
    ? undefined
    : (date as WatDate);
}
