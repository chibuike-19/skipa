// Resend signs webhooks with Svix (brief §10): HMAC-SHA256 over "<svix-id>.<svix-timestamp>.<raw
// body>" keyed with the base64 part of the "whsec_…" secret. The svix-signature header lists one
// or more "v1,<base64>" values (several during secret rotation). Timestamps older or newer than
// five minutes are refused, so a captured request cannot be replayed later.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SVIX_TOLERANCE_SECONDS = 5 * 60;

export interface SvixHeaders {
  id: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
}

export type SvixResult = 'ok' | 'missing_headers' | 'stale' | 'bad_signature';

function secretKey(secret: string): Buffer {
  return Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
}

export function svixSign(secret: string, id: string, timestamp: string, body: Buffer): string {
  return createHmac('sha256', secretKey(secret))
    .update(`${id}.${timestamp}.`)
    .update(body)
    .digest('base64');
}

export function verifySvix(
  secret: string,
  headers: SvixHeaders,
  body: Buffer,
  now: Date = new Date(),
): SvixResult {
  const { id, timestamp, signature } = headers;
  if (id === undefined || timestamp === undefined || signature === undefined)
    return 'missing_headers';
  if (!/^\d{1,12}$/.test(timestamp)) return 'stale';
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > SVIX_TOLERANCE_SECONDS) return 'stale';
  const expected = Buffer.from(svixSign(secret, id, timestamp, body));
  for (const part of signature.split(' ')) {
    const [version, value] = part.split(',');
    if (version !== 'v1' || value === undefined) continue;
    const given = Buffer.from(value);
    if (given.length === expected.length && timingSafeEqual(given, expected)) return 'ok';
  }
  return 'bad_signature';
}
