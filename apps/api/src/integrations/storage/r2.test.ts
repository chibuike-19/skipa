import { describe, expect, it } from 'vitest';

import { encodeSegment, R2AssetStore, signingKey, signRequest } from './r2.ts';

// AWS's published example secret (docs: "Deriving a signing key"), split so no scanner mistakes
// it for a real credential.
const EXAMPLE_SECRET = ['wJalrXUtnFEMI', 'K7MDENG+bPxRfiCYEXAMPLEKEY'].join('/');

describe('SigV4 for R2', () => {
  it('derives the signing key AWS documents', () => {
    expect(signingKey(EXAMPLE_SECRET, '20120215', 'us-east-1', 'iam').toString('hex')).toBe(
      'f4780e2d9f65fa895f9c67b32ce1baf0b0d8a43505a000a1a9e090d414db404d',
    );
  });

  it('encodes path segments per RFC 3986', () => {
    expect(encodeSegment("a b!'()*.webp")).toBe('a%20b%21%27%28%29%2A.webp');
  });

  it('signs every header it sends, with the payload hash and scope', () => {
    const headers = signRequest({
      method: 'PUT',
      host: 'acc.r2.cloudflarestorage.com',
      path: '/bucket/o/1/logo.webp',
      headers: { 'Content-Type': 'image/webp' },
      body: Buffer.from('x'),
      accessKeyId: 'AKID',
      secretAccessKey: 'secret',
      now: new Date('2026-12-02T10:11:12.345Z'),
    });
    expect(headers['x-amz-date']).toBe('20261202T101112Z');
    expect(headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKID\/20261202\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });

  it('PUTs to the bucket path and fails loudly on a refusal', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let status = 200;
    const fakeFetch = ((url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(new Response(null, { status }));
    }) as unknown as typeof fetch;
    const store = new R2AssetStore(
      { accountId: 'acc', accessKeyId: 'AKID', secretAccessKey: 'secret', bucket: 'assets' },
      fakeFetch,
    );
    await store.put('o/org/logo.abc.webp', Buffer.from('img'), 'image/webp');
    expect(calls[0]?.url).toBe('https://acc.r2.cloudflarestorage.com/assets/o/org/logo.abc.webp');
    const sent = calls[0]?.init.headers as Record<string, string>;
    expect(sent['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(sent.host).toBeUndefined();
    status = 403;
    await expect(store.put('k', Buffer.from('x'), 'image/webp')).rejects.toThrow(/403/);
  });
});
