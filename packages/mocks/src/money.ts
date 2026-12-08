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

import { recon, type MockReconItem } from './recon.ts';
import { BRANCHES, ORG, type SeedDispute } from './seed.ts';

export const BODES = '0193a1f2-0000-7000-8000-00000000000c';
export const EKO = '0193a1f2-0000-7000-8000-00000000000d';

type SeedFields = SeedDispute['dispute'];
type Dispute = SeedFields & {
  organisationId?: string;
  storeName?: string;
  branchId?: string;
  branchName?: string;
  evidenceAttempts?: number;
  evidenceLastError?: string | null;
  evidenceLastAttemptAt?: string | null;
};

const STORE_NAMES: Record<string, string> = {
  [ORG.adunni]: 'Adunni Mart',
  [ORG.harbour]: 'Harbour Grocers',
  [BODES]: 'Bode’s Supermarket',
  [EKO]: 'Eko Fresh Market',
};
const storeNameOf = (organisationId: string): string => STORE_NAMES[organisationId] ?? '';
const branchOf = (branchId: string | null) =>
  BRANCHES.find((b) => b.branch.branchId === branchId)?.branch;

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
  ): PlatformDispute => {
    const branch =
      organisationId === ORG.harbour ? branchOf(BRANCHES[2]?.branch.branchId ?? '') : undefined;
    return {
      organisationId,
      createdAt: hoursFromNow(-createdHoursAgo),
      dispute: {
        id: id('d1d1', n),
        orderId: id('e1e1', n),
        createdAt: hoursFromNow(-createdHoursAgo),
        organisationId,
        storeName: storeNameOf(organisationId),
        ...(branch === undefined
          ? {}
          : { branchId: branch.branchId, branchName: branch.branchName }),
        evidenceAttempts: dispute.evidenceSubmittedAt === null ? 0 : 1,
        evidenceLastError: null,
        evidenceLastAttemptAt: dispute.evidenceSubmittedAt,
        ...dispute,
      },
    };
  };
  return [
    d(1, ORG.harbour, 10, {
      orderNumber: 'SKP-VI-00912',
      amountKobo: 4_620_000,
      status: 'open',
      dueAt: hoursFromNow(6),
      evidenceSubmittedAt: null,
      liability: 'store',
      category: 'Goods not received',
      // Canvas SA-Refunds: "Upload failed × 3".
      evidenceAttempts: 3,
      evidenceLastError: 'Paystack: the evidence upload timed out (504). Try again later.',
      evidenceLastAttemptAt: hoursFromNow(-1),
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

interface Movement {
  id: string;
  kind: 'chargeback' | 'payment';
  /** + a chargeback_receivable row, − a receivable_payment row. */
  amountKobo: number;
  reason: string;
  disputeId: string | null;
  orderNumber: string | null;
  createdAt: string;
  recordedByName: string | null;
}

interface Receivable {
  organisationId: string;
  storeName: string;
  movements: Movement[];
}

function seedReceivables(): Receivable[] {
  const m = (
    n: number,
    daysAgo: number,
    kind: Movement['kind'],
    amountKobo: number,
    reason: string,
    dispute: number | null,
    orderNumber: string | null,
    recordedByName: string | null,
  ): Movement => ({
    id: id('7ec0', n),
    kind,
    amountKobo,
    reason,
    disputeId: dispute === null ? null : id('d1d1', dispute),
    orderNumber,
    createdAt: hoursFromNow(-daysAgo * 24),
    recordedByName,
  });
  return [
    {
      organisationId: ORG.harbour,
      storeName: 'Harbour Grocers',
      movements: [m(1, 9, 'chargeback', 1_850_000, 'Chargeback lost', 3, 'SKP-VI-00744', null)],
    },
    {
      organisationId: BODES,
      storeName: 'Bode’s Supermarket',
      movements: [
        m(3, 22, 'chargeback', 980_000, 'Chargeback accepted', 4, 'SKP-SU-00377', null),
        m(4, 5, 'payment', -980_000, 'Bank transfer, ref 000123456789', null, null, 'Tolu Adebayo'),
      ],
    },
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
      dispute: {
        organisationId: ORG.adunni,
        storeName: storeNameOf(ORG.adunni),
        evidenceAttempts: d.evidenceSubmittedAt === null ? 0 : 1,
        evidenceLastError: null,
        evidenceLastAttemptAt: d.evidenceSubmittedAt,
        ...d,
      },
      at: d.createdAt,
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
  const found: Dispute | undefined =
    money.disputes.find((d) => d.dispute.id === disputeId)?.dispute ?? storeDispute;
  if (found === undefined) return 'not-found';
  if (found.status !== 'open' || found.evidenceSubmittedAt !== null) return 'conflict';
  const before = { ...found };
  // The job sends it at once here; the try that succeeds counts and clears the error.
  const at = new Date().toISOString();
  found.status = 'evidence_submitted';
  found.evidenceSubmittedAt = at;
  found.evidenceAttempts = (found.evidenceAttempts ?? 0) + 1;
  found.evidenceLastError = null;
  found.evidenceLastAttemptAt = at;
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

const balanceOf = (r: Receivable): number => r.movements.reduce((n, m) => n + m.amountKobo, 0);

/** listReceivables: stores whose balance isn't zero, largest first, with the 20 latest items. */
export function receivables() {
  return money.receivables
    .map((r) => ({
      organisationId: r.organisationId,
      storeName: r.storeName,
      balanceKobo: balanceOf(r),
      openItems: r.movements.filter((m) => m.kind === 'chargeback').length,
      items: [...r.movements]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 20)
        .map((m) => ({ ...m })),
    }))
    .filter((r) => r.balanceKobo !== 0)
    .sort((a, b) => b.balanceKobo - a.balanceKobo);
}

/**
 * recordReceivablePayment: what a store paid back, with a reason of 10+ characters, never more
 * than it owes (SYS-409). A new receivable_payment entry lowers the balance (CS-04).
 */
export function recordReceivablePayment(
  organisationId: string,
  input: { amountKobo?: unknown; reason?: unknown },
  by: string,
):
  | 'nothing-owed'
  | 'over'
  | { field: string; message: string }
  | ReturnType<typeof receivables>[number] {
  const store = money.receivables.find((r) => r.organisationId === organisationId);
  const amount = input.amountKobo;
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0)
    return { field: 'amountKobo', message: 'amount must be positive' };
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 10) return { field: 'reason', message: 'say how and when it paid' };
  if (store === undefined || balanceOf(store) === 0) return 'nothing-owed';
  if (amount > balanceOf(store)) return 'over';
  money.entrySeq += 1;
  store.movements.push({
    id: id('7ec0', money.entrySeq),
    kind: 'payment',
    amountKobo: -amount,
    reason,
    disputeId: null,
    orderNumber: null,
    createdAt: new Date().toISOString(),
    recordedByName: by,
  });
  const out = receivables().find((r) => r.organisationId === organisationId);
  return (
    out ?? {
      organisationId,
      storeName: store.storeName,
      balanceKobo: 0,
      openItems: store.movements.filter((m) => m.kind === 'chargeback').length,
      items: [],
    }
  );
}

// ---- refunds across stores -----------------------------------------------------------------------

/** Skipa pays for system faults (8.4): a double charge or a price that didn't sync. */
const SKIPA_REASONS = new Set(['charged_twice', 'wrong_price']);

interface StoreRefund {
  id: string;
  orderId: string;
  receiptNumber: string;
  amountKobo: number;
  status: string;
  reason: string;
  createdAt: string;
  [key: string]: unknown;
}

function seedOtherRefunds(): (StoreRefund & { organisationId: string; branchId?: string })[] {
  const harbour = BRANCHES[2]?.branch;
  return [
    {
      id: id('4ef0', 1),
      orderId: id('e1e1', 21),
      receiptNumber: 'BS-00377',
      amountKobo: 980_000,
      status: 'paid',
      reason: 'wrong_price',
      note: null,
      createdAt: hoursFromNow(-18 * 24),
      needsHeadOffice: false,
      declineReason: null,
      paymentMethod: 'bank_transfer',
      paidAt: hoursFromNow(-17 * 24),
      recordedByName: 'Kunle A.',
      ticketId: null,
      organisationId: BODES,
    },
    {
      id: id('4ef0', 2),
      orderId: id('e1e1', 22),
      receiptNumber: 'VI-01341',
      amountKobo: 640_000,
      status: 'approved',
      reason: 'item_missing',
      note: null,
      createdAt: hoursFromNow(-30),
      needsHeadOffice: false,
      declineReason: null,
      paymentMethod: null,
      paidAt: null,
      recordedByName: null,
      ticketId: null,
      organisationId: ORG.harbour,
      ...(harbour === undefined ? {} : { branchId: harbour.branchId }),
    },
  ];
}

/**
 * listAdminRefunds: every store's refunds, newest first, 25 a page, with the store and who pays.
 * `adunni` are Adunni Mart's from the store dashboard's state. No shopper label (masked).
 */
export function platformRefunds(
  adunni: readonly (StoreRefund & { branchId?: string })[],
  query: {
    status: string | null;
    liability: string | null;
    organisationId: string | null;
    cursor: string | null;
  },
): { data: Record<string, unknown>[]; nextCursor: string | null } | 'bad-cursor' {
  const statuses =
    query.status === null || query.status === ''
      ? null
      : query.status.split(',').map((x) => x.trim());
  const all = [...adunni.map((r) => ({ ...r, organisationId: ORG.adunni })), ...seedOtherRefunds()]
    .map((full) => {
      // The super admin's list has no shopper label or findings: personal data stays masked.
      const r: Record<string, unknown> & typeof full = { ...full };
      delete r.shopperLabel;
      delete r.findings;
      const branch = branchOf(typeof r.branchId === 'string' ? r.branchId : null);
      return {
        ...r,
        ...(branch === undefined ? {} : { branchName: branch.branchName }),
        storeName: storeNameOf(r.organisationId),
        liability: SKIPA_REASONS.has(r.reason) ? ('skipa' as const) : ('store' as const),
      };
    })
    .filter(
      (r) =>
        (statuses === null || statuses.includes(r.status)) &&
        (query.liability === null || query.liability === '' || r.liability === query.liability) &&
        (query.organisationId === null || r.organisationId === query.organisationId),
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
  let start = 0;
  if (query.cursor !== null) {
    const at = all.findIndex((r) => r.id === query.cursor);
    if (at < 0) return 'bad-cursor';
    start = at + 1;
  }
  const page = all.slice(start, start + PAGE);
  return {
    data: page,
    nextCursor: all.length > start + PAGE ? (page.at(-1)?.id ?? null) : null,
  };
}

// ---- unmatched items across stores ---------------------------------------------------------------

/** Bode's 20 Nov file missed one sale (canvas SA-Recon): the item behind its unmatched day. */
function bodesItem(): MockReconItem {
  return {
    id: id('1e1e', 1),
    organisationId: BODES,
    branchId: null,
    businessDate: addWatDays(watDate(new Date()), -5),
    subjectType: 'order',
    subjectId: id('e1e1', 31),
    reference: 'SKP-SU-00402',
    amountKobo: 265_000,
    cause: 'pos_missing',
    detail: 'Not in the end-of-day file the POS sent back.',
    status: 'open',
    receiptOk: true,
    posOk: false,
    paystackOk: true,
    liability: 'store',
    resolvedReason: null,
  };
}

/** listAdminReconItems: every store's items, newest day first, 25 a page. */
export function platformReconItems(query: {
  status: string | null;
  organisationId: string | null;
  cause: string | null;
  cursor: string | null;
}): { data: Record<string, unknown>[]; nextCursor: string | null } | 'bad-cursor' {
  const all = [...recon.items(), bodesItem()]
    .filter(
      (i) =>
        (query.status === null || i.status === query.status) &&
        (query.organisationId === null || i.organisationId === query.organisationId) &&
        (query.cause === null || i.cause === query.cause),
    )
    .sort((a, b) =>
      a.businessDate === b.businessDate
        ? b.id.localeCompare(a.id)
        : a.businessDate < b.businessDate
          ? 1
          : -1,
    );
  let start = 0;
  if (query.cursor !== null) {
    const at = all.findIndex((i) => i.id === query.cursor);
    if (at < 0) return 'bad-cursor';
    start = at + 1;
  }
  // The API's item has no resolution reason; that stays in the audit log.
  const page = all.slice(start, start + PAGE).map((item) => ({
    id: item.id,
    subjectType: item.subjectType,
    subjectId: item.subjectId,
    reference: item.reference,
    amountKobo: item.amountKobo,
    cause: item.cause,
    detail: item.detail,
    status: item.status,
    receiptOk: item.receiptOk,
    posOk: item.posOk,
    paystackOk: item.paystackOk,
    liability: item.liability,
    branchId: item.branchId,
    branchName: branchOf(item.branchId)?.branchName ?? null,
    businessDate: item.businessDate,
    organisationId: item.organisationId,
    storeName: storeNameOf(item.organisationId),
  }));
  return {
    data: page,
    nextCursor: all.length > start + PAGE ? (page.at(-1)?.id ?? null) : null,
  };
}

/**
 * runPlatformRecon: queue the match again for a day that has ended, for one store or every store
 * with sales that day. Answers how many stores were queued.
 */
export function runPlatformRecon(
  date: WatDate,
  organisationId: string | null,
): { date: WatDate; queued: number } | 'not-ended' {
  if (date >= watDate(new Date())) return 'not-ended';
  const stores = platformReconDay(date).filter(
    (d) => organisationId === null || d.organisationId === organisationId,
  );
  return { date, queued: stores.length };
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
