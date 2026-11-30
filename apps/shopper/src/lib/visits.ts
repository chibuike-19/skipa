// What this phone remembers about store visits (kept on the phone only): the last store, for the
// "Continue at…" shortcut on Skipa home (D-15), the stores seen before, so returning shoppers skip
// the first-visit intro (SH-12, 01.5), and the store the shopper switched to (D-14).
import type { Schema } from '@skipa/api-client';
import { useSyncExternalStore } from 'react';

export interface StoreVisit {
  branchId: string;
  organisationId: string;
  storeName: string;
  branchName: string;
  logoUrl: string | null;
  /** ISO time of the check-in. */
  at: string;
}

const LAST = 'skipa.lastStore';
const SEEN = 'skipa.seenBranches';
const CURRENT_ORG = 'skipa.currentOrg';

const listeners = new Set<() => void>();
const emit = (): void => {
  for (const l of listeners) l();
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or full storage: the shortcut is a convenience, carry on without it.
  }
  emit();
}

export function lastStore(): StoreVisit | null {
  return read<StoreVisit | null>(LAST, null);
}

/** True the first time this phone checks in at a branch. */
export function isFirstVisit(branchId: string): boolean {
  return !read<string[]>(SEEN, []).includes(branchId);
}

export function recordVisit(visit: StoreVisit): void {
  const seen = read<string[]>(SEEN, []);
  if (!seen.includes(visit.branchId)) write(SEEN, [...seen, visit.branchId]);
  write(LAST, visit);
  write(CURRENT_ORG, visit.organisationId);
}

export function currentOrg(): string | null {
  return read<string | null>(CURRENT_ORG, null);
}

export function switchStore(organisationId: string): void {
  write(CURRENT_ORG, organisationId);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let snapshot = { last: lastStore(), org: currentOrg() };
listeners.add(() => {
  snapshot = { last: lastStore(), org: currentOrg() };
});

export function useVisits(): { last: StoreVisit | null; org: string | null } {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** Tests only. */
export function forgetVisits(): void {
  for (const k of [LAST, SEEN, CURRENT_ORG, SESSION, SESSION_QR]) localStorage.removeItem(k);
  emit();
}

// ---------- the shopping session opened by the entrance QR ----------

export type ShoppingSession = Schema<'ShoppingSession'>;

const SESSION = 'skipa.session';

const SESSION_QR = 'skipa.sessionQr';

/** Kept on the phone so the store screens and offline scanning have the branch and its limits. */
export function saveShoppingSession(session: ShoppingSession, qrCode: string | null = null): void {
  try {
    localStorage.setItem(SESSION, JSON.stringify(session));
    localStorage.setItem(SESSION_QR, JSON.stringify({ sessionId: session.sessionId, qrCode }));
  } catch {
    // ignore: the screens fall back to Skipa home
  }
}

/** The entrance QR the visit started from, so it can be opened again (SH-03). */
export function sessionQrCode(sessionId: string): string | null {
  const s = read<{ sessionId: string; qrCode: string | null } | null>(SESSION_QR, null);
  return s?.sessionId === sessionId ? s.qrCode : null;
}

export function shoppingSession(sessionId: string): ShoppingSession | null {
  const s = read<ShoppingSession | null>(SESSION, null);
  return s?.sessionId === sessionId ? s : null;
}
