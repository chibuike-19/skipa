// The cart's rules, kept free of storage and React so they can be tested on their own (SH-14–16,
// PRD 5.3). Money is integer kobo through @skipa/domain/money; the phone's totals are a preview and
// the server's quote decides prices before paying (SH-16).
import { addKobo, kobo, multiplyKobo, ZERO_KOBO, type Kobo } from '@skipa/domain/money';

export interface CartLine {
  productId: string;
  barcode: string;
  name: string;
  /** Price on the phone when it was scanned; sent as expectedUnitPriceKobo (SH-16). */
  unitPriceKobo: number;
  quantity: number;
  /** ISO time the line was first added (newest first in the cart). */
  addedAt: string;
}

export interface Limits {
  maxValueKobo: number;
  maxItems: number;
}

/** Contract: CartLineInput.quantity max 99. */
export const MAX_QUANTITY = 99;

export type BlockedReason = 'till_only' | 'category_off' | 'price_updating' | 'not_ready';

/** What the API said about the cart the last time it saw it (CartQuote). */
export interface CartQuote {
  priceChanges: { productId: string; oldPriceKobo: number; newPriceKobo: number }[];
  blocked: { productId: string; reason: BlockedReason }[];
  limitExceeded: 'value' | 'items' | null;
}

export interface ProductForCart {
  id: string;
  barcode: string;
  name: string;
  priceKobo: number;
}

/** Scan adds one; a product already in the cart goes up by one and moves to the top. */
export function addOne(lines: readonly CartLine[], p: ProductForCart, now: Date): CartLine[] {
  const existing = lines.find((l) => l.productId === p.id);
  if (existing === undefined)
    return [
      {
        productId: p.id,
        barcode: p.barcode,
        name: p.name,
        unitPriceKobo: p.priceKobo,
        quantity: 1,
        addedAt: now.toISOString(),
      },
      ...lines,
    ];
  const updated = { ...existing, quantity: Math.min(existing.quantity + 1, MAX_QUANTITY) };
  return [updated, ...lines.filter((l) => l.productId !== p.id)];
}

/** Quantity 0 or less removes the line. */
export function setQuantity(
  lines: readonly CartLine[],
  productId: string,
  qty: number,
): CartLine[] {
  if (qty <= 0) return lines.filter((l) => l.productId !== productId);
  return lines.map((l) =>
    l.productId === productId ? { ...l, quantity: Math.min(qty, MAX_QUANTITY) } : l,
  );
}

/** Put a removed line back where it was (Undo, 5 s). */
export function restoreLine(lines: readonly CartLine[], line: CartLine, index: number): CartLine[] {
  const rest = lines.filter((l) => l.productId !== line.productId);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), line, ...rest.slice(at)];
}

/** The price the shopper will pay for a line: the server's new price once it has reported one. */
export function unitPrice(line: CartLine, quote: CartQuote | null): Kobo {
  const change = quote?.priceChanges.find((c) => c.productId === line.productId);
  return kobo(change?.newPriceKobo ?? line.unitPriceKobo);
}

export function isBlocked(line: CartLine, quote: CartQuote | null): boolean {
  return quote?.blocked.some((b) => b.productId === line.productId) ?? false;
}

/** Lines that can be paid for through Skipa (blocked ones are paid at a till). */
export function payable(lines: readonly CartLine[], quote: CartQuote | null): CartLine[] {
  return lines.filter((l) => !isBlocked(l, quote));
}

export function lineTotal(line: CartLine, quote: CartQuote | null): Kobo {
  return multiplyKobo(unitPrice(line, quote), line.quantity);
}

export function totals(
  lines: readonly CartLine[],
  quote: CartQuote | null,
): { itemCount: number; totalKobo: Kobo } {
  const pay = payable(lines, quote);
  return {
    itemCount: pay.reduce((n, l) => n + l.quantity, 0),
    totalKobo: pay.length === 0 ? ZERO_KOBO : addKobo(...pay.map((l) => lineTotal(l, quote))),
  };
}

/** Over the basket limit (PRD 5.3, CART-004)? Checked on the phone, so it works offline. */
export function overLimit(
  t: { itemCount: number; totalKobo: Kobo },
  limits: Limits,
): 'value' | 'items' | null {
  if (t.totalKobo > limits.maxValueKobo) return 'value';
  if (t.itemCount > limits.maxItems) return 'items';
  return null;
}

/** The + on a line is disabled when one more would pass the item limit or the line's maximum. */
export function canAddOneMore(
  lines: readonly CartLine[],
  line: CartLine,
  quote: CartQuote | null,
  limits: Limits,
): boolean {
  return line.quantity < MAX_QUANTITY && totals(lines, quote).itemCount < limits.maxItems;
}

/** The shopper accepted the new prices: they become the prices the cart expects. */
export function acceptPrices(lines: readonly CartLine[], quote: CartQuote): CartLine[] {
  return lines.map((l) => {
    const change = quote.priceChanges.find((c) => c.productId === l.productId);
    return change === undefined ? l : { ...l, unitPriceKobo: change.newPriceKobo };
  });
}
