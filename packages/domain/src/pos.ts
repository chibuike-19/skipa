// The shared internal POS format (AD §6.7). Every connector maps its vendor's data to these types,
// so the catalogue sync and (from M5) the postings worker never see vendor fields.
import { isValidBarcode } from './catalogue.ts';

export type PosProduct = {
  posProductId: string;
  barcode: string | null;
  name: string;
  department: string | null;
  branchCode: string;
  priceKobo: number;
  stockQty: number | null;
  active: boolean;
  variablePrice: boolean;
  soldByWeight: boolean;
};

export type PosSaleLine = {
  posProductId: string;
  barcode: string | null;
  quantity: number;
  unitPriceKobo: number;
  lineTotalKobo: number;
};

export type PosSale = {
  idempotencyKey: string;
  receiptNumber: string;
  branchCode: string;
  tillId: string;
  paidAt: string;
  lines: PosSaleLine[];
  totalKobo: number;
  tenders: { channel: 'card' | 'bank_transfer' | 'ussd'; amountKobo: number; reference: string }[];
};

export type PosRefund = {
  idempotencyKey: string;
  originalReceiptNumber: string;
  branchCode: string;
  tillId: string;
  refundedAt: string;
  reason: 'refund' | 'chargeback';
  lines: PosSaleLine[];
  totalKobo: number;
  method: string;
};

export type PosPostResult =
  | { ok: true; posReference: string }
  | { ok: false; retryable: boolean; code: string; detail: string };

/** A row a connector could not turn into a PosProduct, with the line people see in the file. */
export type PosRowError = { row: number; error: string };

export function isPosRowError(item: PosProduct | PosRowError): item is PosRowError {
  return 'error' in item;
}

/** Stored barcode format (products.barcode CHECK): EAN-8, UPC-A or EAN-13 digits. */
const BARCODE_FORMAT = /^(\d{8}|\d{12,13})$/;
const BRANCH_CODE = /^[A-Z]{2,4}$/;
export const MAX_PRODUCT_NAME = 200;
export const MAX_POS_PRICE_KOBO = 100_000_000; // ₦1,000,000 per item

/**
 * Why a product from the POS cannot be stored, or null when it can. Files are checked strictly
 * (GS1 check digit, since people type them); API connectors only need the stored format, because
 * a store's own POS may hold in-house codes. A zero price is allowed only for variable-price items,
 * which are never sellable through Skipa (CT-05) and keep no branch price.
 */
export function posProductProblem(
  p: PosProduct,
  options: { strictBarcode: boolean },
): string | null {
  if (p.posProductId.trim() === '') return 'pos_product_id is empty';
  if (p.posProductId.length > 64) return 'pos_product_id is longer than 64 characters';
  if (p.name.trim() === '') return 'name is empty';
  if (p.name.length > MAX_PRODUCT_NAME)
    return `name is longer than ${String(MAX_PRODUCT_NAME)} characters`;
  if (!BRANCH_CODE.test(p.branchCode)) return 'branch_code must be 2–4 capital letters';
  if (p.barcode !== null) {
    if (!BARCODE_FORMAT.test(p.barcode)) return 'barcode must be 8, 12 or 13 digits';
    if (options.strictBarcode && !isValidBarcode(p.barcode)) return 'barcode check digit is wrong';
  }
  if (!Number.isSafeInteger(p.priceKobo) || p.priceKobo < 0) return 'price is not a valid amount';
  if (p.priceKobo > MAX_POS_PRICE_KOBO) return 'price is above ₦1,000,000';
  if (p.priceKobo === 0 && !p.variablePrice) return 'price is zero';
  if (p.stockQty !== null && (!Number.isSafeInteger(p.stockQty) || p.stockQty < 0))
    return 'stock_qty must be a whole number, 0 or more';
  return null;
}

// ---- postings (PO-03–05, AD §6.7) -----------------------------------------------------------------

/** Waits after the 1st, 2nd, 3rd and 4th failure; every later failure waits the last one. */
export const POSTING_BACKOFF_MINUTES = [1, 2, 5, 10] as const;
/** A posting still failing this long after it was queued is dead (POS-012, `pos_missing`). */
export const POSTING_GIVE_UP_MS = 24 * 60 * 60 * 1000;
/** Failures of one posting before head office and the super admin are told (PO-05). */
export const POSTING_ALERT_AFTER = 5;
/** Consecutive failures across an organisation's postings that pause them all ... */
export const POSTING_BREAKER_FAILURES = 5;
/** ... for this long (a POS that is down is not hammered). */
export const POSTING_BREAKER_PAUSE_MS = 10 * 60 * 1000;

export function postingDelayMs(failures: number): number {
  const index = Math.min(Math.max(failures, 1), POSTING_BACKOFF_MINUTES.length) - 1;
  return (POSTING_BACKOFF_MINUTES[index] ?? 10) * 60_000;
}

export type PostingFailure = {
  status: 'failed' | 'dead';
  /** When to try again; null once dead. */
  nextAttemptAt: Date | null;
  /** Tell people now: the 5th failure, a rejection the POS will never accept, or giving up. */
  alert: boolean;
};

/**
 * What happens to a posting after a failed attempt. `failures` counts this one. Rejections the POS
 * will never accept (validation) stop at once; anything else is retried for 24 hours.
 */
export function afterPostingFailure(input: {
  failures: number;
  retryable: boolean;
  createdAt: Date;
  now: Date;
}): PostingFailure {
  const { failures, retryable, createdAt, now } = input;
  if (!retryable || now.getTime() - createdAt.getTime() >= POSTING_GIVE_UP_MS)
    return { status: 'dead', nextAttemptAt: null, alert: true };
  return {
    status: 'failed',
    nextAttemptAt: new Date(now.getTime() + postingDelayMs(failures)),
    alert: failures === POSTING_ALERT_AFTER,
  };
}

// ---- daily files and shift-close (PO-03, PO-06) ----------------------------------------------------

export type PosChannel = PosSale['tenders'][number]['channel'];

/** What the Skipa till took on one WAT business day at one branch (PO-06). */
export type ShiftCloseReport = {
  date: string;
  branchCode: string;
  tillId: string;
  sales: { count: number; amountKobo: number };
  byChannel: { channel: PosChannel; count: number; amountKobo: number }[];
  /** Refunds recorded by the store and lost chargebacks, both given back at the till. */
  refunds: { count: number; amountKobo: number };
  itemsSold: number;
};

const CHANNELS: readonly PosChannel[] = ['card', 'bank_transfer', 'ussd'];

/**
 * The shift-close totals from the day's postings (the Skipa till's own record). Every channel is
 * listed, with zeros, so the report always has the same shape.
 */
export function shiftCloseReport(
  day: { date: string; branchCode: string; tillId: string },
  items: readonly (PosSale | PosRefund)[],
): ShiftCloseReport {
  const sales = { count: 0, amountKobo: 0 };
  const refunds = { count: 0, amountKobo: 0 };
  const byChannel = new Map(CHANNELS.map((c) => [c, { channel: c, count: 0, amountKobo: 0 }]));
  let itemsSold = 0;
  for (const item of items) {
    if (!('receiptNumber' in item)) {
      refunds.count += 1;
      refunds.amountKobo += item.totalKobo;
      continue;
    }
    sales.count += 1;
    sales.amountKobo += item.totalKobo;
    for (const line of item.lines) itemsSold += line.quantity;
    for (const tender of item.tenders) {
      const entry = byChannel.get(tender.channel);
      if (!entry) continue;
      entry.count += 1;
      entry.amountKobo += tender.amountKobo;
    }
  }
  return { ...day, sales, byChannel: [...byChannel.values()], refunds, itemsSold };
}
