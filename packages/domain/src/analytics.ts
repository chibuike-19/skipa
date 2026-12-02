// Analytics rules (AD §9, AN-01–11). Pure: no I/O.

/** A client may send events this far in the future (clock skew) ... */
export const MAX_FUTURE_MS = 5 * 60 * 1000;
/** ... and this old (an offline phone's outbox, AD §9.2). */
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Longest string property kept; longer ones are cut. */
export const MAX_PROPERTY_LENGTH = 200;

type Value = string | number | boolean | null;

/**
 * Keep only the plan's properties, as plain values: strings cut to 200 characters, numbers that
 * are finite; anything else (objects, arrays) is dropped (AN-03, AN-06).
 */
export function cleanProperties(
  properties: Record<string, unknown>,
  allowed: readonly string[],
): { kept: Record<string, Value>; dropped: string[] } {
  const kept: Record<string, Value> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(properties)) {
    if (!allowed.includes(key)) {
      dropped.push(key);
      continue;
    }
    if (value === null || typeof value === 'boolean') kept[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) kept[key] = value;
    else if (typeof value === 'string') kept[key] = value.slice(0, MAX_PROPERTY_LENGTH);
    else dropped.push(key);
  }
  return { kept, dropped };
}

/** Why an event's time is refused, or null (the client's clock or a very old outbox). */
export function occurredAtProblem(occurredAt: Date, receivedAt: Date): string | null {
  const t = occurredAt.getTime();
  if (Number.isNaN(t)) return 'occurredAt is not a time';
  if (t > receivedAt.getTime() + MAX_FUTURE_MS) return 'occurredAt is in the future';
  if (t < receivedAt.getTime() - MAX_AGE_MS) return 'occurredAt is more than 7 days old';
  return null;
}

/** Device class and browser from the User-Agent (AN-02 `device`, `browser`; no model strings). */
export function userAgentClass(userAgent: string | undefined): {
  device: 'mobile' | 'tablet' | 'desktop' | null;
  browser: 'chrome' | 'safari' | 'firefox' | 'samsung' | 'opera' | 'edge' | 'other' | null;
} {
  if (userAgent === undefined || userAgent === '') return { device: null, browser: null };
  const ua = userAgent.toLowerCase();
  const device = /ipad|tablet/.test(ua)
    ? 'tablet'
    : /mobi|iphone|android/.test(ua)
      ? 'mobile'
      : 'desktop';
  const browser = /samsungbrowser/.test(ua)
    ? 'samsung'
    : /opr\/|opera/.test(ua)
      ? 'opera'
      : /edg\//.test(ua)
        ? 'edge'
        : /firefox|fxios/.test(ua)
          ? 'firefox'
          : /chrome|crios/.test(ua)
            ? 'chrome'
            : /safari/.test(ua)
              ? 'safari'
              : 'other';
  return { device, browser };
}

/** Who PostHog counts an event for: the shopper, else the device, else the staff member. */
export function distinctIdOf(e: {
  shopperId: string | null;
  deviceId: string | null;
  userId: string | null;
}): string {
  return e.shopperId ?? e.deviceId ?? e.userId ?? 'skipa-server';
}

/**
 * Over the monthly cap (AN-07): money and state events from the server always go; client UI events
 * are kept 1 in `sampleEvery`, by a stable hash of the event id so a retry decides the same way.
 */
export function forwardDecision(e: {
  source: 'client' | 'server';
  id: string;
  monthCount: number;
  monthlyCap: number;
}): boolean {
  if (e.monthlyCap <= 0 || e.monthCount < e.monthlyCap) return true;
  if (e.source === 'server') return true;
  const sampleEvery = 10;
  let hash = 0;
  for (const ch of e.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % sampleEvery === 0;
}
