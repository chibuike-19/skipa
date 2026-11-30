// The visit's cart on the phone (SH-14–16): changes apply at once and are saved to IndexedDB, so
// scanning and editing work offline and survive closing the app (IR-13). When online, the cart is
// sent to the API a moment after the last change; its quote brings server prices, items the store
// paused, the limit, and whether the branch was switched off (CART-002) or the visit ended (CART-001).
//
// A visit with no cart change for the session's timeout (default 60 min) is paused on the phone too
// (SH-03, 01.7). Its cart stays saved for 24 h per branch: checking in again at that branch carries
// the lines into the new visit, where prices are checked again before paying (IR-13).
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
import { DEFAULT_TIMEOUT_MINUTES, SAVED_CART_MS, writeSummary } from './saved-cart.ts';

export { DEFAULT_TIMEOUT_MINUTES, SAVED_CART_MS };

export type CartProblem = 'switched_off' | 'timed_out';

export interface CartState {
  lines: CartLine[];
  /** False until the saved cart has been read from the phone. */
  loaded: boolean;
  /** The last quote from the API, for the lines as they were then. */
  quote: CartQuote | null;
  /** The branch was switched off (API), or the visit timed out (API or this phone). */
  problem: CartProblem | null;
  /** When the cart last changed, or the visit began: the timeout counts from here. */
  lastActiveAt: string | null;
}

/** Quiet time after the last change before the cart goes to the API. */
export const SYNC_DEBOUNCE_MS = 800;

const EMPTY: CartState = {
  lines: [],
  loaded: false,
  quote: null,
  problem: null,
  lastActiveAt: null,
};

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

function persist(sessionId: string): Promise<void> {
  const s = store(sessionId);
  const updatedAt = s.state.lastActiveAt ?? new Date().toISOString();
  const itemCount = s.state.lines.reduce((n, l) => n + l.quantity, 0);
  writeSummary(
    itemCount === 0
      ? null
      : { sessionId, branchId: s.branchId, qrCode: s.qrCode, itemCount, updatedAt },
    sessionId,
  );
  return shopDb()
    .carts.put({
      sessionId,
      branchId: s.branchId,
      qrCode: s.qrCode,
      lines: s.state.lines,
      updatedAt,
    })
    .then(() => undefined)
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
  set(sessionId, {
    lines,
    loaded: true,
    lastActiveAt: s.state.lastActiveAt ?? saved?.updatedAt ?? new Date().toISOString(),
  });
  // A new visit is saved straight away, so its start time survives closing the app.
  if (saved === undefined) await persist(sessionId);
  return s.state;
}

function change(sessionId: string, lines: CartLine[]): void {
  set(sessionId, { lines, lastActiveAt: new Date().toISOString() });
  void persist(sessionId);
  scheduleSync(sessionId);
}

/** Every unit in the cart, paused lines included (what "N items saved" counts). */
export const savedItems = (lines: readonly CartLine[]): number =>
  lines.reduce((n, l) => n + l.quantity, 0);

/** True when the visit has had no cart change for the timeout (SH-03). */
export function isIdle(state: CartState, timeoutMinutes: number, now = Date.now()): boolean {
  return (
    state.lastActiveAt !== null && now - Date.parse(state.lastActiveAt) > timeoutMinutes * 60_000
  );
}

/**
 * A new visit at a branch takes the cart saved there in the last 24 h (the newest, if several);
 * older ones are deleted. Returns the number of items carried over.
 */
export async function carryOverSavedCart(
  sessionId: string,
  branchId: string,
  qrCode: string | null,
  now = Date.now(),
): Promise<number> {
  const db = shopDb();
  const saved = await db.carts.where('branchId').equals(branchId).toArray();
  const others = saved.filter((c) => c.sessionId !== sessionId);
  const recent = others
    .filter((c) => c.lines.length > 0 && now - Date.parse(c.updatedAt) < SAVED_CART_MS)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  await db.carts.bulkDelete(others.map((c) => c.sessionId));
  for (const c of others) {
    const old = stores.get(c.sessionId);
    if (old?.timer !== undefined) clearTimeout(old.timer);
    stores.delete(c.sessionId);
  }
  const s = store(sessionId);
  s.branchId = branchId;
  s.qrCode = qrCode;
  set(sessionId, {
    lines: recent?.lines ?? [],
    loaded: true,
    quote: null,
    problem: null,
    lastActiveAt: new Date(now).toISOString(),
  });
  await persist(sessionId);
  return recent?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0;
}

/** "Start a new cart": forget what this branch had saved. */
export async function discardSavedCarts(branchId: string): Promise<void> {
  const db = shopDb();
  const saved = await db.carts.where('branchId').equals(branchId).toArray();
  await db.carts.bulkDelete(saved.map((c) => c.sessionId));
  for (const c of saved) {
    writeSummary(null, c.sessionId);
    stores.delete(c.sessionId);
  }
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
  /** Paused on the phone after the timeout (the API says the same with CART-001). */
  timeOut(sessionId: string): void {
    if (store(sessionId).state.problem === null) set(sessionId, { problem: 'timed_out' });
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
        // A visit paused on the phone stays paused; only a new check-in reopens it.
        problem: s.state.problem === 'timed_out' ? 'timed_out' : null,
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
