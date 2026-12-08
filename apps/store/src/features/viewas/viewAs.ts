// "View as store" (SA-03, SA-ViewAs): a Skipa team member opens this dashboard read-only as the
// store's head office. The super admin starts the view (with a logged reason) and opens
// /view-as#token=…&expiresAt=…&reason=… in a new tab; the fragment never reaches a server. The
// token is kept for this tab only (sessionStorage) and sent as `Authorization: Bearer`, so the
// tab's own staff cookie, if any, is untouched. The API refuses every write with AUTH-008, and the
// session ends by itself after at most an hour (30 minutes idle).
//
// Live updates: the stream authenticates by cookie only, so a store view refreshes by polling
// (packages/api-client realtime fallback).

const KEY = 'skipa.store.viewAs';
/** Set when this tab's view ends: the tab then shows "ended", not the staff sign-in. */
const ENDED = 'skipa.store.viewAs.ended';

export interface ViewAs {
  token: string;
  /** When the API ends the view (ISO). */
  expiresAt: string;
  reason: string;
  /** When this tab received it (ISO): the banner's "started". */
  startedAt: string;
}

const isViewAs = (v: unknown): v is ViewAs =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as ViewAs).token === 'string' &&
  typeof (v as ViewAs).expiresAt === 'string' &&
  typeof (v as ViewAs).reason === 'string' &&
  typeof (v as ViewAs).startedAt === 'string';

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    // Storage switched off: there is no store view in this tab.
    return null;
  }
}

/** The view in this tab, or null (none, or past its end). */
export function currentViewAs(now = Date.now()): ViewAs | null {
  const raw = storage()?.getItem(KEY) ?? null;
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (isViewAs(v) && Date.parse(v.expiresAt) > now) return v;
  } catch {
    // Not ours: forget it.
  }
  endViewAs();
  return null;
}

export const isViewingAs = (): boolean => currentViewAs() !== null;

export function endViewAs(): void {
  storage()?.removeItem(KEY);
  storage()?.setItem(ENDED, '1');
}

/** This tab held a store view that has ended (expired, timed out or exited). */
export const viewAsEnded = (): boolean => storage()?.getItem(ENDED) === '1';

/** The tab goes back to being an ordinary store dashboard tab (staff sign-in). */
export function forgetViewAs(): void {
  storage()?.removeItem(KEY);
  storage()?.removeItem(ENDED);
}

/** The token sent with every API call while a view is open. */
export function viewAsHeaders(): Record<string, string> {
  const v = currentViewAs();
  return v === null ? {} : { Authorization: `Bearer ${v.token}` };
}

/**
 * Reads a view from a URL fragment (`token`, `expiresAt`, `reason`) and keeps it for this tab.
 * Returns it, or null when the fragment holds none or it has already ended.
 */
export function acceptViewAs(hash: string, now = new Date()): ViewAs | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('token') ?? '';
  const expiresAt = params.get('expiresAt') ?? '';
  const reason = params.get('reason') ?? '';
  if (!/^[A-Za-z0-9._-]{10,100}$/.test(token) || Number.isNaN(Date.parse(expiresAt))) return null;
  if (Date.parse(expiresAt) <= now.getTime()) return null;
  const v: ViewAs = { token, expiresAt, reason, startedAt: now.toISOString() };
  storage()?.setItem(KEY, JSON.stringify(v));
  storage()?.removeItem(ENDED);
  return v;
}
