// The visit's cart on the phone (SH-14–16): changes apply at once and are saved to IndexedDB, so
// scanning and editing work offline and survive closing the app (IR-13). When online, the cart is
// sent to the API a moment after the last change; its quote brings server prices, items the store
// paused, the limit, and whether the branch was switched off (CART-002) or the visit ended (CART-001).
import { ApiError, unwrap } from '@skipa/api-client';
import { useSyncExternalStore } from 'react';

import { api } from '../../api.ts';
import { shopDb } from '../scan/shop-db.ts';
import {
  acceptPrices,
  addOne,
  restoreLine,
  setQuantity,
  type CartLine,
  type CartQuote,
  type ProductForCart,
} from './cart-model.ts';

export type CartProblem = 'switched_off' | 'timed_out';

export interface CartState {
  lines: CartLine[];
  /** False until the saved cart has been read from the phone. */
  loaded: boolean;
  /** The last quote from the API, for the lines as they were then. */
  quote: CartQuote | null;
  /** Set by the API: the branch was switched off, or the visit timed out. */
  problem: CartProblem | null;
}

/** Quiet time after the last change before the cart goes to the API. */
export const SYNC_DEBOUNCE_MS = 800;

const EMPTY: CartState = { lines: [], loaded: false, quote: null, problem: null };

interface Store {
  state: CartState;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | undefined;
  syncing: Promise<CartState> | undefined;
  branchId: string;
  qrCode: string | null;
}

const stores = new Map<string, Store>();

function store(sessionId: string): Store {
  let s = stores.get(sessionId);
  if (s === undefined) {
    s = {
      state: EMPTY,
      listeners: new Set(),
      timer: undefined,
      syncing: undefined,
      branchId: '',
      qrCode: null,
    };
    stores.set(sessionId, s);
  }
  return s;
}

function set(sessionId: string, patch: Partial<CartState>): void {
  const s = store(sessionId);
  s.state = { ...s.state, ...patch };
  for (const l of s.listeners) l();
}

function persist(sessionId: string): void {
  const s = store(sessionId);
  void shopDb()
    .carts.put({
      sessionId,
      branchId: s.branchId,
      qrCode: s.qrCode,
      lines: s.state.lines,
      updatedAt: new Date().toISOString(),
    })
    .catch(() => undefined);
}

/** Read the saved cart for this visit (once); later calls return the same state. */
export async function openCart(
  sessionId: string,
  branchId: string,
  qrCode: string | null = null,
): Promise<CartState> {
  const s = store(sessionId);
  s.branchId = branchId;
  s.qrCode ??= qrCode;
  if (s.state.loaded) return s.state;
  const saved = await shopDb()
    .carts.get(sessionId)
    .catch(() => undefined);
  // Lines added while the saved cart was being read win over the saved copy.
  const lines = s.state.lines.length > 0 ? s.state.lines : (saved?.lines ?? []);
  s.qrCode ??= saved?.qrCode ?? null;
  set(sessionId, { lines, loaded: true });
  return s.state;
}

function change(sessionId: string, lines: CartLine[]): void {
  set(sessionId, { lines });
  persist(sessionId);
  scheduleSync(sessionId);
}

export const cart = {
  add(sessionId: string, product: ProductForCart, now = new Date()): CartLine[] {
    const lines = addOne(store(sessionId).state.lines, product, now);
    change(sessionId, lines);
    return lines;
  },
  setQuantity(sessionId: string, productId: string, quantity: number): void {
    change(sessionId, setQuantity(store(sessionId).state.lines, productId, quantity));
  },
  remove(sessionId: string, productId: string): void {
    change(sessionId, setQuantity(store(sessionId).state.lines, productId, 0));
  },
  restore(sessionId: string, line: CartLine, index: number): void {
    change(sessionId, restoreLine(store(sessionId).state.lines, line, index));
  },
  /** The shopper saw the new prices and goes on: they become the expected prices. */
  acceptPrices(sessionId: string): void {
    const { quote, lines } = store(sessionId).state;
    if (quote === null) return;
    set(sessionId, { quote: { ...quote, priceChanges: [] } });
    change(sessionId, acceptPrices(lines, quote));
  },
  state(sessionId: string): CartState {
    return store(sessionId).state;
  },
};

function scheduleSync(sessionId: string): void {
  const s = store(sessionId);
  if (s.timer !== undefined) clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    s.timer = undefined;
    if (navigator.onLine) void syncCart(sessionId).catch(() => undefined);
  }, SYNC_DEBOUNCE_MS);
}

/**
 * Send the cart and take the API's quote. Concurrent calls share one request. Network failures
 * reject (the cart stays as it is on the phone); CART-001/CART-002 are recorded as the problem.
 */
export function syncCart(sessionId: string): Promise<CartState> {
  const s = store(sessionId);
  if (s.syncing !== undefined) return s.syncing;
  const lines = s.state.lines;
  s.syncing = unwrap(
    api.PUT('/v1/sessions/{sessionId}/cart', {
      params: { path: { sessionId } },
      body: {
        items: lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          expectedUnitPriceKobo: l.unitPriceKobo,
        })),
        clientUpdatedAt: new Date().toISOString(),
      },
    }),
  )
    .then((q) => {
      // A quote for lines that have since changed is still right about the products it lists.
      set(sessionId, {
        quote: { priceChanges: q.priceChanges, blocked: q.blocked, limitExceeded: q.limitExceeded },
        problem: null,
      });
      return s.state;
    })
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.code === 'CART-002') {
        set(sessionId, { problem: 'switched_off' });
        return s.state;
      }
      if (error instanceof ApiError && error.code === 'CART-001') {
        set(sessionId, { problem: 'timed_out' });
        return s.state;
      }
      throw error;
    })
    .finally(() => {
      s.syncing = undefined;
    });
  return s.syncing;
}

export function useCart(sessionId: string): CartState {
  const s = store(sessionId);
  return useSyncExternalStore(
    (listener) => {
      s.listeners.add(listener);
      return () => s.listeners.delete(listener);
    },
    () => s.state,
  );
}

/** Tests only. */
export function forgetCarts(): void {
  for (const s of stores.values()) if (s.timer !== undefined) clearTimeout(s.timer);
  stores.clear();
}
