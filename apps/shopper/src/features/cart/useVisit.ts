// Everything the scan and cart screens share for one visit: the session, the catalogue, the cart
// with its totals and limit, and the link to the API (cart sync after changes, branch switch-off
// and catalogue updates by SSE on `session:<id>`, and the cart polled every 10 s).
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { subscribeLive } from '../../api.ts';
import { useOnline } from '../../lib/online.ts';
import { sessionQrCode, type ShoppingSession } from '../../lib/visits.ts';
import { loadCatalogue, type Catalogue } from '../scan/catalogue.ts';
import { overLimit, totals, type CartQuote } from './cart-model.ts';
import {
  cart as cartActions,
  DEFAULT_TIMEOUT_MINUTES,
  isIdle,
  openCart,
  syncCart,
  useCart,
  type CartState,
} from './cart-store.ts';

/** How often an open scan or cart screen checks for the timeout. */
const IDLE_CHECK_MS = 30_000;

/** "Shown on the next sync, within 10 s" (SH-F03 03.10). */
export const CART_POLL_MS = 10_000;

export const catalogueQuery = (branchId: string) =>
  queryOptions({
    queryKey: ['catalogue', branchId],
    queryFn: () => loadCatalogue(branchId),
    // Runs offline too: loadCatalogue falls back to the copy on the phone.
    networkMode: 'always',
    staleTime: 5 * 60_000,
    gcTime: Infinity,
    retry: 1,
  });

export interface Visit {
  session: ShoppingSession;
  catalogue: Catalogue | undefined;
  catalogueError: unknown;
  retryCatalogue: () => void;
  cart: CartState;
  quote: CartQuote | null;
  itemCount: number;
  totalKobo: number;
  limit: 'value' | 'items' | null;
  online: boolean;
}

export function useVisit(session: ShoppingSession): Visit {
  const { sessionId, branch } = session;
  const queryClient = useQueryClient();
  const catalogue = useQuery(catalogueQuery(branch.branchId));
  const cart = useCart(sessionId);
  const online = useOnline();

  useEffect(() => {
    void openCart(sessionId, branch.branchId, sessionQrCode(sessionId));
  }, [sessionId, branch.branchId]);

  // The timeout (SH-03): checked on opening, every 30 s, and when the app comes back to the front.
  const timeoutMinutes = session.sessionTimeoutMinutes ?? DEFAULT_TIMEOUT_MINUTES;
  useEffect(() => {
    const check = () => {
      if (isIdle(cartActions.state(sessionId), timeoutMinutes)) cartActions.timeOut(sessionId);
    };
    check();
    const timer = setInterval(check, IDLE_CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [sessionId, timeoutMinutes, cart.loaded]);

  // Back online: send the cart so prices and the branch status are fresh.
  useEffect(() => {
    if (online && cart.loaded) void syncCart(sessionId).catch(() => undefined);
  }, [online, cart.loaded, sessionId]);

  useEffect(() => {
    const sub = subscribeLive({
      channels: [`session:${sessionId}`],
      onEvent: (event) => {
        if (event.type === 'catalogue.updated')
          void queryClient.invalidateQueries({ queryKey: ['catalogue', branch.branchId] });
        if (event.type === 'branch.status' || event.type === 'catalogue.updated')
          void syncCart(sessionId).catch(() => undefined);
      },
      poll: () => {
        if (navigator.onLine) void syncCart(sessionId).catch(() => undefined);
      },
      pollIntervalMs: CART_POLL_MS,
      // The API does not send branch.status or catalogue.updated yet (backend log, SKP-13).
      alwaysPoll: true,
    });
    return () => {
      sub.close();
    };
  }, [sessionId, branch.branchId, queryClient]);

  const t = useMemo(() => totals(cart.lines, cart.quote), [cart.lines, cart.quote]);
  // Checked on the phone with the session's limits (the server applies the same ones), so it is
  // right offline and straight after an edit.
  const limit = overLimit(t, session.limits);

  return {
    session,
    catalogue: catalogue.data,
    catalogueError: catalogue.error,
    retryCatalogue: () => void catalogue.refetch(),
    cart,
    quote: cart.quote,
    itemCount: t.itemCount,
    totalKobo: t.totalKobo,
    limit,
    online,
  };
}
