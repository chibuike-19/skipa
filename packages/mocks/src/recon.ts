// Reconciliation (SD-Recon, PO-05–09, 12.3, 12.4), mirroring apps/api recon/service.ts and
// pos/service.ts: each day's three-way match of receipts, POS sales and Paystack settlements per
// branch; the items that don't match, with their cause, who pays and what can be done (retry the
// POS posting, or head office resolves with a reason); the payout report that ties a settlement to
// the day's sales; the Skipa till's shift close; the POS connection's health; and the files a
// file-exchange POS swaps with Skipa. Adunni Mart only: yesterday has three open items (canvas
// SD-Recon), a day last week one more, and a day before that one already resolved.
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';

import { BRANCHES, ORG } from './seed.ts';

const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';
const DAYS = 14;

export interface BranchDay {
  date: WatDate;
  branchId: string;
  receipts: number;
  salesKobo: number;
  posSalesKobo: number;
  refunds: { count: number; amountKobo: number };
  itemsSold: number;
}

export interface MockReconItem {
  id: string;
  organisationId: string;
  branchId: string | null;
  businessDate: WatDate;
  subjectType: string;
  subjectId: string;
  reference: string;
  amountKobo: number;
  cause: string;
  detail: string;
  status: 'open' | 'resolved';
  receiptOk: boolean;
  posOk: boolean;
  paystackOk: boolean;
  liability: 'store' | 'skipa' | null;
  resolvedReason: string | null;
}

export interface MockPayout {
  date: WatDate;
  receipts: number;
  salesKobo: number;
  paystackFeesKobo: number;
  skipaFeeKobo: number;
  chargebacksKobo: number;
  payoutKobo: number;
  refundsPaidByStoreKobo: number;
  status: 'tied' | 'mismatch' | 'awaiting_payout';
  bankLast4: string | null;
  bankName: string | null;
  /** The day Paystack paid out (gap 46); null until it has. */
  paidOutOn: WatDate | null;
}

export interface MockPosFile {
  id: string;
  organisationId: string;
  branchId: string | null;
  kind: 'products' | 'sales_refunds' | 'shift_close' | 'weights';
  direction: 'inbound' | 'outbound';
  businessDate: WatDate | null;
  status: string;
  rowCount: number;
  createdAt: string;
  csv: string;
}

/** Causes fixed by sending the posting again (recon/service.ts RETRYABLE). */
export const RETRYABLE = new Set(['pos_missing', 'refund_not_posted']);

const id = (prefix: string, n: number) =>
  `0193a1f2-${prefix}-7000-8000-${String(n).padStart(12, '0')}`;

function seedDays(today: WatDate): BranchDay[] {
  const out: BranchDay[] = [];
  for (let i = 0; i < DAYS; i++) {
    const date = addWatDays(today, -i);
    for (const [branchId, base, avg] of [
      [LK, 120, 15_950_00],
      [IK, 70, 12_400_00],
    ] as const) {
      // Today so far is a part day.
      const receipts = Math.round((base + ((i * 7) % 30)) * (i === 0 ? 0.4 : 1));
      const salesKobo = receipts * avg + ((i * 3_350_00) % 1_000_00);
      // Yesterday one Ikeja sale (SKP-IK-02219, ₦22,180) never reached the POS.
      const posSalesKobo = i === 1 && branchId === IK ? salesKobo - 2_218_000 : salesKobo;
      out.push({
        date,
        branchId,
        receipts,
        salesKobo,
        posSalesKobo,
        refunds: i % 4 === 1 ? { count: 1, amountKobo: 930_000 } : { count: 0, amountKobo: 0 },
        itemsSold: receipts * 6 + (i % 5),
      });
    }
  }
  return out;
}

function seedItems(today: WatDate): MockReconItem[] {
  const yesterday = addWatDays(today, -1);
  const item = (
    n: number,
    fields: Omit<MockReconItem, 'id' | 'organisationId' | 'subjectId' | 'resolvedReason'> & {
      resolvedReason?: string;
    },
  ): MockReconItem => ({
    id: id('8888', n),
    organisationId: ORG.adunni,
    subjectId: id('4444', 900 + n),
    resolvedReason: null,
    ...fields,
  });
  return [
    item(1, {
      branchId: IK,
      businessDate: yesterday,
      subjectType: 'order',
      reference: 'SKP-IK-02219',
      amountKobo: 2_218_000,
      cause: 'pos_missing',
      detail: 'The POS didn’t accept the sale after 5 tries (19:02–19:44). Stock not deducted.',
      status: 'open',
      receiptOk: true,
      posOk: false,
      paystackOk: true,
      liability: 'skipa',
    }),
    item(2, {
      branchId: LK,
      businessDate: yesterday,
      subjectType: 'payment',
      reference: 'SKP-LK-04815',
      amountKobo: 1_245_000,
      cause: 'duplicate_charge',
      detail: 'Paystack took a second payment (T284917612) for an order already paid',
      status: 'open',
      receiptOk: true,
      posOk: true,
      paystackOk: false,
      liability: 'skipa',
    }),
    item(3, {
      branchId: LK,
      businessDate: yesterday,
      subjectType: 'order',
      reference: 'SKP-LK-04711',
      amountKobo: 930_000,
      cause: 'price_mismatch',
      detail: 'Charged ₦9,300; the POS price was ₦8,100. The price sync was 6 hours late.',
      status: 'open',
      receiptOk: true,
      posOk: false,
      paystackOk: true,
      liability: 'store',
    }),
    item(4, {
      branchId: LK,
      businessDate: addWatDays(today, -3),
      subjectType: 'refund',
      reference: 'SKP-LK-04650',
      amountKobo: 390_000,
      cause: 'refund_not_posted',
      detail: 'The refund was paid but the POS hasn’t taken it back into stock',
      status: 'open',
      receiptOk: true,
      posOk: false,
      paystackOk: true,
      liability: 'store',
    }),
    item(5, {
      branchId: null,
      businessDate: addWatDays(today, -5),
      subjectType: 'settlement',
      reference: 'PSTK-SETTLE-3381',
      amountKobo: 54_000,
      cause: 'payout_amount_mismatch',
      detail: 'The settlement was ₦540 short of the receipts less fees',
      status: 'resolved',
      receiptOk: true,
      posOk: true,
      paystackOk: false,
      liability: 'skipa',
      resolvedReason: 'Paystack paid the ₦540 in the next settlement (ref PSTK-SETTLE-3390).',
    }),
  ];
}

/** Paystack's fee in the mock: 1.5% plus ₦100 a payment, capped at ₦2,000 a payment. */
const feesFor = (receipts: number, salesKobo: number) =>
  Math.min(Math.round(salesKobo * 0.015) + receipts * 10_000, receipts * 200_000);

function seedPayouts(days: BranchDay[], today: WatDate): MockPayout[] {
  const out: MockPayout[] = [];
  for (let i = 1; i < DAYS; i++) {
    const date = addWatDays(today, -i);
    const both = days.filter((d) => d.date === date);
    const receipts = both.reduce((n, d) => n + d.receipts, 0);
    const salesKobo = both.reduce((n, d) => n + d.salesKobo, 0);
    const fees = feesFor(receipts, salesKobo);
    const chargebacksKobo = i === 6 ? 740_000 : 0;
    out.push({
      date,
      receipts,
      salesKobo,
      paystackFeesKobo: fees,
      // Pilot: no Skipa fee (D-21).
      skipaFeeKobo: 0,
      chargebacksKobo,
      payoutKobo: salesKobo - fees - chargebacksKobo,
      refundsPaidByStoreKobo: both.reduce((n, d) => n + d.refunds.amountKobo, 0),
      // Yesterday's settlement arrives today.
      status: i === 1 ? 'awaiting_payout' : 'tied',
      bankLast4: '2041',
      bankName: 'GTBank',
      paidOutOn: i === 1 ? null : addWatDays(date, 1),
    });
  }
  return out;
}

function seedFiles(today: WatDate): MockPosFile[] {
  const yesterday = addWatDays(today, -1);
  const at = (date: WatDate, hh: string) => new Date(`${date}T${hh}:00+01:00`).toISOString();
  return [
    {
      id: id('6767', 1),
      organisationId: ORG.adunni,
      branchId: IK,
      kind: 'sales_refunds',
      direction: 'outbound',
      businessDate: yesterday,
      status: 'ready',
      rowCount: 92,
      createdAt: at(today, '02:05'),
      csv: 'receipt_number,barcode,quantity,amount_kobo\nIK-02219,6150000100019,1,2218000\n',
    },
    {
      id: id('6767', 2),
      organisationId: ORG.adunni,
      branchId: IK,
      kind: 'shift_close',
      direction: 'outbound',
      businessDate: yesterday,
      status: 'ready',
      rowCount: 4,
      createdAt: at(today, '02:05'),
      csv: 'channel,count,amount_kobo\ncard,57,70680000\n',
    },
    {
      id: id('6767', 3),
      organisationId: ORG.adunni,
      branchId: IK,
      kind: 'sales_refunds',
      direction: 'outbound',
      businessDate: addWatDays(today, -2),
      status: 'confirmed',
      rowCount: 88,
      createdAt: at(yesterday, '02:05'),
      csv: 'receipt_number,barcode,quantity,amount_kobo\n',
    },
    {
      id: id('6767', 4),
      organisationId: ORG.adunni,
      branchId: null,
      kind: 'products',
      direction: 'inbound',
      businessDate: null,
      status: 'processed',
      rowCount: 2_311,
      createdAt: at(addWatDays(today, -2), '07:40'),
      csv: 'barcode,name,price_kobo,stock\n',
    },
  ];
}

const state = {
  days: [] as BranchDay[],
  items: new Map<string, MockReconItem>(),
  payouts: [] as MockPayout[],
  files: new Map<string, MockPosFile>(),
  retried: [] as string[],
};

export function resetRecon(): void {
  const today = watDate(new Date());
  state.days = seedDays(today);
  state.items = new Map(seedItems(today).map((i) => [i.id, i]));
  state.payouts = seedPayouts(state.days, today);
  state.files = new Map(seedFiles(today).map((f) => [f.id, f]));
  state.retried = [];
}
resetRecon();

export const recon = {
  days: (): BranchDay[] => state.days,
  items: (): MockReconItem[] =>
    [...state.items.values()].sort((a, b) =>
      a.businessDate === b.businessDate
        ? b.id.localeCompare(a.id)
        : a.businessDate < b.businessDate
          ? 1
          : -1,
    ),
  item: (itemId: string): MockReconItem | undefined => state.items.get(itemId),
  resolve(itemId: string, reason: string): MockReconItem | undefined {
    const found = state.items.get(itemId);
    if (found === undefined) return undefined;
    found.status = 'resolved';
    found.resolvedReason = reason;
    return found;
  },
  retry(itemId: string): void {
    state.retried.push(itemId);
  },
  retried: (): string[] => [...state.retried],
  payout: (date: string): MockPayout | undefined => state.payouts.find((p) => p.date === date),
  payouts: (): MockPayout[] => state.payouts,
  files: (): MockPosFile[] =>
    [...state.files.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
  file: (fileId: string): MockPosFile | undefined => state.files.get(fileId),
};
