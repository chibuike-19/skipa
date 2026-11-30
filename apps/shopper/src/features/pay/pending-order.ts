// The order being paid, kept on the phone (SH-19, PY-03): Confirming works after Paystack's
// redirect, a reload or a dropped connection, and Pay reuses the order instead of creating a
// second one. Cleared once the receipt arrives.
export interface PendingOrder {
  orderId: string;
  sessionId: string;
  branchId: string;
  totalKobo: number;
  /** For the cart: the order was made from these lines. */
  signature: string;
}

const KEY = 'skipa.pendingOrder';

export function pendingOrder(): PendingOrder | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? null : (JSON.parse(raw) as PendingOrder);
  } catch {
    return null;
  }
}

export function savePendingOrder(order: PendingOrder): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(order));
  } catch {
    // ignore: Confirming still works from the URL while the tab is open
  }
}

export function clearPendingOrder(orderId: string): void {
  try {
    if (pendingOrder()?.orderId === orderId) localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** Same lines, same quantities, same prices → the same order can be paid again. */
export function cartSignature(
  lines: readonly { productId: string; quantity: number; unitPriceKobo: number }[],
): string {
  return lines
    .map((l) => `${l.productId}:${String(l.quantity)}:${String(l.unitPriceKobo)}`)
    .sort()
    .join('|');
}
