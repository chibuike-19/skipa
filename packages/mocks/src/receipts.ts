// The store's receipts (SD-Receipts, SD-02, SD-05, CS-01): paid sales at Adunni Mart's branches
// and one at Harbour, each with its order, payment, POS posting, payout and exit check. They line
// up with the other seeds: the exit check log (seed.ts seedExitLog) by receipt number, refunds
// (seedStoreRefunds) and chargebacks (seedStoreDisputes) by order. A sale's status is worked out
// when it is read, from its refund and dispute as they stand then (handlers/receipts.ts).
import {
  BRANCHES,
  CATALOGUE_CATEGORIES,
  CATALOGUE_PRODUCTS,
  ORG,
  seedExitLog,
  seedStoreDisputes,
  seedStoreRefunds,
  fixtures,
  type SeedExitLogRow,
} from './seed.ts';

export interface SaleLine {
  id: string;
  name: string;
  barcode: string;
  quantity: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
  categoryName: string;
}

export interface MockSale {
  receiptId: string;
  orderId: string;
  orderNumber: string;
  receiptNumber: string;
  organisationId: string;
  branchId: string;
  branchName: string;
  items: SaleLine[];
  itemCount: number;
  totalKobo: number;
  channel: 'card' | 'transfer' | 'ussd';
  reference: string;
  cardBin: string | null;
  cardLast4: string | null;
  createdAt: string;
  paidAt: string;
  /** The exit check at the door, when there was one (newest first). */
  exitChecks: SeedExitLogRow['check'][];
  posReference: string;
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const plus = (iso: string, seconds: number) =>
  new Date(Date.parse(iso) + seconds * 1000).toISOString();

const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';
const VI = BRANCHES[2]?.branch.branchId ?? '';
const NAMES: Record<string, string> = {
  [LK]: 'Lekki Phase 1',
  [IK]: 'Ikeja GRA',
  [VI]: 'Victoria Island',
};

const sellable = CATALOGUE_PRODUCTS.filter((p) => p.status === 'available');
const categoryName = (id: string) => CATALOGUE_CATEGORIES.find((c) => c.id === id)?.name ?? '';

/**
 * Lines from the catalogue, `count` products starting at `from`, one or two of each. With a fixed
 * total (a refund or chargeback amount), the last line is charged what remains.
 */
function lines(n: number, count: number, from: number, total?: number): SaleLine[] {
  const out: SaleLine[] = [];
  for (let i = 0; i < count; i++) {
    const p = sellable[(from + i) % sellable.length];
    if (p === undefined) continue;
    const quantity = i % 3 === 1 ? 2 : 1;
    out.push({
      id: `0193a1f2-5555-7000-8000-${String(n * 100 + i).padStart(12, '0')}`,
      name: p.name,
      barcode: p.barcode,
      quantity,
      unitPriceKobo: p.priceKobo,
      lineTotalKobo: p.priceKobo * quantity,
      categoryName: categoryName(p.categoryId),
    });
  }
  if (total !== undefined) {
    const sumBeforeLast = () => out.slice(0, -1).reduce((s, l) => s + l.lineTotalKobo, 0);
    // Fewer lines until the others leave something for the last one to be charged.
    while (out.length > 1 && sumBeforeLast() >= total) out.splice(-2, 1);
    const last = out.at(-1);
    const before = sumBeforeLast();
    if (last !== undefined && total - before > 0) {
      last.quantity = 1;
      last.unitPriceKobo = total - before;
      last.lineTotalKobo = total - before;
    }
  }
  return out;
}

interface Spec {
  number: string;
  branchId?: string;
  paidMinutesAgo: number;
  channel: MockSale['channel'];
  items: number;
  /** The amount when it must match a refund or chargeback. */
  totalKobo?: number;
  orderId?: string;
}

/** The sales, newest first. Exit checks come from the exit log; refunds and disputes by order. */
export function seedStoreSales(): MockSale[] {
  const refunds = seedStoreRefunds().map((r) => r.refund);
  const disputes = seedStoreDisputes().map((d) => d.dispute);
  const exits = seedExitLog().map((r) => r.check);
  const refund = (receiptNumber: string) => refunds.find((r) => r.receiptNumber === receiptNumber);
  const dispute = (orderNumber: string) => disputes.find((d) => d.orderNumber === orderNumber);
  // Paid just before the exit check (or, with a refund, before it was asked for).
  const beforeExit = (receiptNumber: string, fallback: number) => {
    const e = exits.find((x) => x.receiptNumber === receiptNumber);
    return e === undefined ? fallback : (Date.now() - Date.parse(e.startedAt)) / 60_000 + 3;
  };
  const beforeRefund = (receiptNumber: string) => {
    const r = refund(receiptNumber);
    return r === undefined ? 60 : (Date.now() - Date.parse(r.createdAt)) / 60_000 + 45;
  };
  const withRefund = (number: string, channel: MockSale['channel'], items: number): Spec => {
    const r = refund(number);
    return {
      number,
      paidMinutesAgo: beforeRefund(number),
      channel,
      items,
      ...(r === undefined ? {} : { totalKobo: r.amountKobo, orderId: r.orderId }),
      ...(number.startsWith('IK') ? { branchId: IK } : {}),
    };
  };
  const withDispute = (number: string, daysAgo: number, items: number): Spec => {
    const d = dispute(`SKP-${number}`);
    return {
      number,
      paidMinutesAgo: daysAgo * 24 * 60,
      channel: 'card',
      items,
      ...(d === undefined ? {} : { totalKobo: d.amountKobo, orderId: d.orderId }),
      ...(number.startsWith('IK') ? { branchId: IK } : {}),
    };
  };

  const specs: Spec[] = [
    { number: 'LK-04831', paidMinutesAgo: 4, channel: 'transfer', items: 4 },
    { number: 'LK-04822', paidMinutesAgo: beforeExit('LK-04822', 11), channel: 'card', items: 6 },
    { number: 'LK-04821', paidMinutesAgo: beforeExit('LK-04821', 19), channel: 'card', items: 8 },
    {
      number: 'IK-01905',
      branchId: IK,
      paidMinutesAgo: beforeExit('IK-01905', 17),
      channel: 'card',
      items: 3,
    },
    {
      number: 'LK-04816',
      paidMinutesAgo: beforeExit('LK-04816', 28),
      channel: 'transfer',
      items: 5,
    },
    { number: 'LK-04812', paidMinutesAgo: beforeExit('LK-04812', 41), channel: 'card', items: 9 },
    withRefund('IK-01902', 'transfer', 4),
    {
      number: 'LK-04807',
      paidMinutesAgo: beforeExit('LK-04807', 52) + 90,
      channel: 'ussd',
      items: 2,
    },
    { number: 'LK-04804', paidMinutesAgo: beforeExit('LK-04804', 59), channel: 'card', items: 10 },
    withRefund('LK-04818', 'ussd', 5),
    { number: 'LK-04801', paidMinutesAgo: beforeExit('LK-04801', 66), channel: 'card', items: 7 },
    {
      number: 'LK-04798',
      paidMinutesAgo: beforeExit('LK-04798', 73),
      channel: 'transfer',
      items: 3,
    },
    withRefund('LK-04809', 'transfer', 6),
    withRefund('LK-04815', 'card', 4),
    withRefund('LK-04790', 'card', 6),
    {
      number: 'LK-04788',
      paidMinutesAgo: beforeExit('LK-04788', 2 * 24 * 60),
      channel: 'card',
      items: 4,
    },
    {
      number: 'LK-04761',
      paidMinutesAgo: beforeExit('LK-04761', 3 * 24 * 60),
      channel: 'card',
      items: 3,
    },
    withDispute('LK-04760', 4, 12),
    withRefund('LK-04711', 'card', 3),
    withRefund('LK-04650', 'transfer', 2),
    withDispute('IK-01877', 8, 5),
    withDispute('LK-04402', 21, 9),
  ];
  const sales = specs.map((s, i): MockSale => {
    const n = i + 1;
    const branchId = s.branchId ?? LK;
    const paidAt = minutesAgo(s.paidMinutesAgo);
    const items = lines(n, s.items, n * 3, s.totalKobo);
    const totalKobo = items.reduce((sum, l) => sum + l.lineTotalKobo, 0);
    const card = s.channel === 'card';
    // LK-04822 is the pack's receipt fixture, so the shopper app and the dashboard agree on its ID.
    const fixture = s.number === fixtures.receipt.receiptNumber;
    return {
      receiptId: fixture
        ? fixtures.receipt.id
        : `0193a1f2-7777-7000-8000-${String(100 + n).padStart(12, '0')}`,
      orderId: fixture
        ? fixtures.receipt.orderId
        : (s.orderId ?? `0193a1f2-4444-7000-8000-${String(100 + n).padStart(12, '0')}`),
      orderNumber: `SKP-${s.number}`,
      receiptNumber: s.number,
      organisationId: ORG.adunni,
      branchId,
      branchName: NAMES[branchId] ?? '',
      items,
      itemCount: items.reduce((sum, l) => sum + l.quantity, 0),
      totalKobo,
      channel: s.channel,
      reference: `T2849${String(17_553 + n * 37).padStart(5, '0')}`,
      cardBin: card ? '506099' : null,
      cardLast4: card ? String(4000 + n * 97).slice(-4) : null,
      createdAt: plus(paidAt, -40),
      paidAt,
      exitChecks: exits
        .filter((e) => e.receiptNumber === s.number && Date.parse(e.startedAt) > Date.parse(paidAt))
        .map((e) => ({ ...e })),
      posReference: String(778_100 + n),
    };
  });
  const harbour: MockSale = {
    receiptId: '0193a1f2-7777-7000-8000-000000000199',
    orderId: '0193a1f2-4444-7000-8000-000000000199',
    orderNumber: 'SKP-VI-01377',
    receiptNumber: 'VI-01377',
    organisationId: ORG.harbour,
    branchId: VI,
    branchName: NAMES[VI] ?? '',
    items: lines(99, 2, 0),
    itemCount: 0,
    totalKobo: 0,
    channel: 'card',
    reference: 'T284999001',
    cardBin: '539983',
    cardLast4: '1104',
    createdAt: minutesAgo(31),
    paidAt: minutesAgo(30),
    exitChecks: [],
    posReference: '120044',
  };
  harbour.itemCount = harbour.items.reduce((s, l) => s + l.quantity, 0);
  harbour.totalKobo = harbour.items.reduce((s, l) => s + l.lineTotalKobo, 0);
  return [...sales, harbour].sort((a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt));
}

let sales: MockSale[] = [];

export function resetSales(): void {
  sales = seedStoreSales();
}

export const storeSales = {
  all: (): MockSale[] => sales,
  byReceiptId: (id: string): MockSale | undefined => sales.find((s) => s.receiptId === id),
};
