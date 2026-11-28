import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  DeviceTokens,
  hashOtp,
  hashToken,
  newOtpCode,
  newSessionToken,
  SignedTokens,
} from './tokens.ts';
import { base32Encode, hotp, otpauthUrl, totp, verifyTotp } from './totp.ts';

const secret = () => randomBytes(32).toString('base64');
const deviceId = '01934f2a-0000-7000-8000-000000000001';

describe('session tokens', () => {
  it('are 32 random bytes and stored only as SHA-256', () => {
    const token = newSessionToken();
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(hashToken(token)).toHaveLength(32);
    expect(newSessionToken()).not.toBe(token);
  });
});

describe('OTP codes', () => {
  it('are six digits and hashed with the challenge id', () => {
    for (let i = 0; i < 50; i++) expect(newOtpCode()).toMatch(/^\d{6}$/);
    const pepper = randomBytes(32);
    expect(hashOtp(pepper, 'a', '123456').equals(hashOtp(pepper, 'b', '123456'))).toBe(false);
  });
});

describe('device tokens', () => {
  it('verifies its own tokens and nothing else', () => {
    const tokens = new DeviceTokens(secret());
    const token = tokens.issue(deviceId);
    expect(tokens.verify(token)).toBe(deviceId);
    expect(new DeviceTokens(secret()).verify(token)).toBeUndefined();
    expect(tokens.verify(`${deviceId}.x`)).toBeUndefined();
    expect(tokens.verify(`not-a-uuid.${token.split('.')[1] ?? ''}`)).toBeUndefined();
    expect(tokens.verify(`${token}.extra`)).toBeUndefined();
    expect(tokens.verify(undefined)).toBeUndefined();
  });
});

describe('signed tokens', () => {
  it('round-trips claims until expiry', () => {
    const key = secret();
    const tokens = new SignedTokens<{ d: string }>(key, 'registration');
    const now = new Date('2026-11-28T10:00:00Z');
    const token = tokens.issue({ d: deviceId }, new Date('2026-11-28T10:15:00Z'));
    expect(tokens.verify(token, now)).toMatchObject({ d: deviceId });
    expect(tokens.verify(token, new Date('2026-11-28T10:15:00Z'))).toBeUndefined();
    expect(new SignedTokens(key, 'other').verify(token, now)).toBeUndefined();
    const [body = '', mac = ''] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ d: 'x', exp: 9e15 })).toString('base64url');
    expect(tokens.verify(`${forged}.${mac}`, now)).toBeUndefined();
    expect(tokens.verify(`${body}.${mac}x`, now)).toBeUndefined();
  });
});

describe('TOTP (RFC 6238 vectors, SHA-1)', () => {
  const key = Buffer.from('12345678901234567890');
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ])('at %i s is %s', (seconds, expected) => {
    expect(totp(key, new Date(seconds * 1000), 8)).toBe(expected);
  });

  it('matches RFC 4226 HOTP values', () => {
    expect(hotp(key, 0)).toBe('755224');
    expect(hotp(key, 9)).toBe('520489');
  });

  it('accepts one step either side and nothing further', () => {
    const at = new Date('2026-11-28T10:00:15Z');
    const code = totp(key, at);
    expect(verifyTotp(key, code, at)).toBe(true);
    expect(verifyTotp(key, code, new Date(at.getTime() + 30_000))).toBe(true);
    expect(verifyTotp(key, code, new Date(at.getTime() - 30_000))).toBe(true);
    expect(verifyTotp(key, code, new Date(at.getTime() + 90_000))).toBe(false);
    expect(verifyTotp(key, 'abc123', at)).toBe(false);
  });

  it('encodes base32 and the otpauth URL', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(otpauthUrl(key, 'tolu@skipa.test')).toBe(
      'otpauth://totp/Skipa%3Atolu%40skipa.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Skipa&algorithm=SHA1&digits=6&period=30',
    );
  });
});
