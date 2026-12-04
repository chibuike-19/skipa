// The reason gate (RB-05): a 30-minute grant per shopper, asked for with a reason, held in this tab
// only (never stored), and sent as X-Skipa-Access-Grant with that shopper's reads. It is dropped
// when it expires; signing out forgets every grant.
import { useEffect, useSyncExternalStore } from 'react';

export interface Grant {
  token: string;
  expiresAt: string;
  reason: string;
}

let grants = new Map<string, Grant>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export const accessGrants = {
  /** The shopper's grant while it lasts. */
  get(shopperId: string, now = Date.now()): Grant | undefined {
    const g = grants.get(shopperId);
    return g !== undefined && Date.parse(g.expiresAt) > now ? g : undefined;
  },
  set(shopperId: string, grant: Grant): void {
    grants = new Map(grants).set(shopperId, grant);
    emit();
  },
  /** Forget one shopper's grant (it expired). */
  drop(shopperId: string): void {
    if (!grants.has(shopperId)) return;
    grants = new Map(grants);
    grants.delete(shopperId);
    emit();
  },
  clear(): void {
    grants = new Map();
    emit();
  },
};

export function useGrant(shopperId: string): Grant | undefined {
  const all = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => grants,
    () => grants,
  );
  const g = all.get(shopperId);
  // At expiry the grant is dropped, so the page masks again without a reload.
  useEffect(() => {
    if (g === undefined) return;
    const timer = setTimeout(
      () => {
        accessGrants.drop(shopperId);
      },
      Math.max(0, Date.parse(g.expiresAt) - Date.now()),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [g, shopperId]);
  return g;
}
