// Cloudflare R2 through its S3 API, signed with AWS Signature Version 4 by hand (region `auto`):
// one PUT per brand image, so no S3 SDK is added to the approved stack.
import { createHash, createHmac } from 'node:crypto';

import { IMMUTABLE, type AssetStore } from './types.ts';

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

const sha256Hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) =>
  createHmac('sha256', key).update(data).digest();

/** RFC 3986 encoding of one path segment, as SigV4 requires. */
export function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** kSigning = HMAC chain over date, region, service and "aws4_request". */
export function signingKey(secret: string, date: string, region: string, service: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), service), 'aws4_request');
}

/** Headers for a signed S3 request (exported for tests). */
export function signRequest(input: {
  method: string;
  host: string;
  path: string;
  headers: Record<string, string>;
  body: Buffer;
  accessKeyId: string;
  secretAccessKey: string;
  now: Date;
  region?: string;
  service?: string;
}): Record<string, string> {
  const region = input.region ?? 'auto';
  const service = input.service ?? 's3';
  const amzDate = input.now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const date = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(input.body);
  const headers: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(input.headers).map(([k, v]) => [k.toLowerCase(), v.trim()]),
    ),
    host: input.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  const names = Object.keys(headers).sort();
  const canonical = [
    input.method,
    input.path,
    '',
    ...names.map((n) => `${n}:${headers[n] ?? ''}`),
    '',
    names.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonical)].join('\n');
  const signature = createHmac('sha256', signingKey(input.secretAccessKey, date, region, service))
    .update(toSign)
    .digest('hex');
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
  };
}

export class R2AssetStore implements AssetStore {
  readonly kind = 'r2' as const;
  private readonly config: R2Config;
  private readonly fetchFn: typeof fetch;

  constructor(config: R2Config, fetchFn: typeof fetch = fetch) {
    this.config = config;
    this.fetchFn = fetchFn;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const host = `${this.config.accountId}.r2.cloudflarestorage.com`;
    const path = `/${encodeSegment(this.config.bucket)}/${key.split('/').map(encodeSegment).join('/')}`;
    const headers = signRequest({
      method: 'PUT',
      host,
      path,
      headers: { 'content-type': contentType, 'cache-control': IMMUTABLE },
      body,
      accessKeyId: this.config.accessKeyId,
      secretAccessKey: this.config.secretAccessKey,
      now: new Date(),
    });
    // fetch sets Host itself (same value as signed).
    const sent = { ...headers };
    delete sent.host;
    const response = await this.fetchFn(`https://${host}${path}`, {
      method: 'PUT',
      headers: sent,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(15_000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`R2 refused the upload (${String(response.status)})`);
  }
}
