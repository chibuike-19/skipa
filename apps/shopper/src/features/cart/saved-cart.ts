// The latest saved cart, in localStorage so Skipa home can offer "Continue" without loading
// IndexedDB (Dexie) on first paint. The cart itself is in IndexedDB (cart-store.ts).

/** SH-03: a saved cart is kept this long per branch. */
export const SAVED_CART_MS = 24 * 60 * 60_000;
/** Used when the session doesn't say (ShoppingSession.sessionTimeoutMinutes is optional). */
export const DEFAULT_TIMEOUT_MINUTES = 60;

const SUMMARY = 'skipa.savedCart';

/** What Skipa home shows without opening IndexedDB: the latest saved cart. */
export interface SavedCartSummary {
  sessionId: string;
  branchId: string;
  qrCode: string | null;
  itemCount: number;
  updatedAt: string;
}

export function savedCartSummary(now = Date.now()): SavedCartSummary | null {
  try {
    const raw = localStorage.getItem(SUMMARY);
    if (raw === null) return null;
    const s = JSON.parse(raw) as SavedCartSummary;
    return s.itemCount > 0 && now - Date.parse(s.updatedAt) < SAVED_CART_MS ? s : null;
  } catch {
    return null;
  }
}

export function writeSummary(summary: SavedCartSummary | null, sessionId: string): void {
  try {
    if (summary !== null) localStorage.setItem(SUMMARY, JSON.stringify(summary));
    else if (savedCartSummary(0)?.sessionId === sessionId) localStorage.removeItem(SUMMARY);
  } catch {
    // ignore: Skipa home just won't offer the shortcut
  }
}
