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
