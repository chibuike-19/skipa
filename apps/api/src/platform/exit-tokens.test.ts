import { generateKeyPairSync, randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { branchShort, ExitTokens } from './exit-tokens.ts';

const pem = () =>
  generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

describe('ExitTokens (NF-10)', () => {
  const k1 = { kid: 'k1', privateKeyPem: pem() };
  const k2 = { kid: 'k2', privateKeyPem: pem() };
  const claims = {
    tokenId: randomUUID(),
    branchShort: branchShort('0193a1f2-0000-7000-8000-0000000000a1'),
    expiresAt: new Date('2026-11-25T14:05:41Z'),
  };

  it('signs a compact token that verifies to the same claims', () => {
    const tokens = new ExitTokens([k1]);
    const token = tokens.sign(claims);
    expect(token).toMatch(/^v1\.k1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(token.length).toBeLessThan(180);
    expect(tokens.verify(token)).toEqual(claims);
    expect(claims.branchShort).toBe('000000a1');
  });

  it('carries no receipt data, only the token id, branch and expiry', () => {
    const payload = new ExitTokens([k1]).sign(claims).split('.')[2] ?? '';
    expect(Object.keys(JSON.parse(Buffer.from(payload, 'base64url').toString()) as object)).toEqual(
      ['j', 'b', 'e'],
    );
  });

  it('rejects tampering, unknown keys and other shapes', () => {
    const tokens = new ExitTokens([k1]);
    const token = tokens.sign(claims);
    const [v, kid, payload, sig] = token.split('.') as [string, string, string, string];
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), e: 9e9 }),
    ).toString('base64url');
    expect(tokens.verify(`${v}.${kid}.${forged}.${sig}`)).toBeUndefined();
    expect(tokens.verify(`${v}.k9.${payload}.${sig}`)).toBeUndefined();
    expect(new ExitTokens([k2]).verify(token)).toBeUndefined();
    expect(tokens.verify('LK-04822')).toBeUndefined();
    expect(tokens.verify(`v2.${kid}.${payload}.${sig}`)).toBeUndefined();
  });

  it('signs with the first key and still verifies tokens from the others (rotation)', () => {
    const old = new ExitTokens([k1]).sign(claims);
    const rotated = new ExitTokens([k2, k1]);
    expect(rotated.verify(old)).toEqual(claims);
    expect(rotated.sign(claims).startsWith('v1.k2.')).toBe(true);
  });
});
