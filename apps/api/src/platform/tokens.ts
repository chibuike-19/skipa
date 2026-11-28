// Opaque and signed tokens for identity (AD §6.3).
//   session token       32 random bytes, base64url; only its SHA-256 is stored.
//   device token        "<deviceId>.<HMAC-SHA256(DEVICE_TOKEN_SECRET, 'device:'+deviceId)>".
//   signed token        "<base64url JSON>.<HMAC>": short-lived claims (registration token).
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const b64url = (b: Buffer) => b.toString('base64url');

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function newSessionToken(): string {
  return b64url(randomBytes(32));
}

/** SHA-256 of a session or invite token: what the database stores. */
export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/** A 6-digit code from a CSPRNG (AD §6.3). */
export function newOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** HMAC-SHA256(OTP_PEPPER, challengeId ‖ code). */
export function hashOtp(pepper: Buffer, challengeId: string, code: string): Buffer {
  return createHmac('sha256', pepper).update(`${challengeId}:${code}`).digest();
}

export function sameHash(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class DeviceTokens {
  private readonly secret: Buffer;

  constructor(secretBase64: string) {
    this.secret = Buffer.from(secretBase64, 'base64');
  }

  private sign(deviceId: string) {
    return b64url(createHmac('sha256', this.secret).update(`device:${deviceId}`).digest());
  }

  issue(deviceId: string): string {
    return `${deviceId}.${this.sign(deviceId)}`;
  }

  /** The device id, or undefined if the token is malformed or not ours. */
  verify(token: string | undefined): string | undefined {
    if (token === undefined || token.length > 200) return undefined;
    const [id, signature, extra] = token.split('.');
    if (id === undefined || signature === undefined || extra !== undefined || !UUID.test(id))
      return undefined;
    return safeEqual(signature, this.sign(id)) ? id : undefined;
  }
}

/** Signed, expiring claims. The purpose is part of the MAC, so tokens cannot be swapped. */
export class SignedTokens<T extends object> {
  private readonly secret: Buffer;
  private readonly purpose: string;

  constructor(secretBase64: string, purpose: string) {
    this.secret = Buffer.from(secretBase64, 'base64');
    this.purpose = purpose;
  }

  private mac(body: string) {
    return b64url(createHmac('sha256', this.secret).update(`${this.purpose}.${body}`).digest());
  }

  issue(claims: T, expiresAt: Date): string {
    const body = b64url(Buffer.from(JSON.stringify({ ...claims, exp: expiresAt.getTime() })));
    return `${body}.${this.mac(body)}`;
  }

  verify(token: string, now = new Date()): T | undefined {
    if (token.length > 4_096) return undefined;
    const [body, signature, extra] = token.split('.');
    if (body === undefined || signature === undefined || extra !== undefined) return undefined;
    if (!safeEqual(signature, this.mac(body))) return undefined;
    let claims: T & { exp?: unknown };
    try {
      claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { exp?: unknown };
    } catch {
      return undefined;
    }
    if (typeof claims.exp !== 'number' || claims.exp <= now.getTime()) return undefined;
    return claims;
  }
}
