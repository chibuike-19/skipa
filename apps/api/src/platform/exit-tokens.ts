// Signed exit QR tokens (NF-10, D-16, AD §6.5): `v1.<kid>.<base64url(payload)>.<base64url(sig)>`
// with payload {"j": exit token id, "b": short branch id, "e": expiry in unix seconds}, Ed25519.
// The token carries no receipt data; the exit app sends it to the server, which looks the receipt
// up by `j`. The first key signs; every configured key verifies, so keys can rotate with overlap.
import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';

export interface SigningKey {
  kid: string;
  privateKeyPem: string;
}

export interface ExitClaims {
  /** receipts.exit_token_id */
  tokenId: string;
  /** Last 8 hex digits of the branch id: a quick wrong-branch check before any lookup. */
  branchShort: string;
  expiresAt: Date;
}

const b64url = (b: Buffer) => b.toString('base64url');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function branchShort(branchId: string): string {
  return branchId.replace(/-/g, '').slice(-8).toLowerCase();
}

function uuidToB64(id: string): string {
  return b64url(Buffer.from(id.replace(/-/g, ''), 'hex'));
}

function b64ToUuid(text: string): string | undefined {
  const bytes = Buffer.from(text, 'base64url');
  if (bytes.length !== 16 || b64url(bytes) !== text) return undefined;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class ExitTokens {
  private readonly signer: { kid: string; key: KeyObject };
  private readonly verifiers = new Map<string, KeyObject>();

  constructor(keys: readonly SigningKey[]) {
    const first = keys[0];
    if (!first) throw new Error('at least one exit token signing key is required');
    for (const k of keys)
      this.verifiers.set(k.kid, createPublicKey(createPrivateKey(k.privateKeyPem)));
    this.signer = { kid: first.kid, key: createPrivateKey(first.privateKeyPem) };
  }

  sign(claims: ExitClaims): string {
    if (!UUID.test(claims.tokenId)) throw new Error('exit token id must be a UUID');
    const payload = b64url(
      Buffer.from(
        JSON.stringify({
          j: uuidToB64(claims.tokenId),
          b: claims.branchShort,
          e: Math.floor(claims.expiresAt.getTime() / 1000),
        }),
      ),
    );
    const head = `v1.${this.signer.kid}.${payload}`;
    return `${head}.${b64url(sign(null, Buffer.from(head), this.signer.key))}`;
  }

  /** The claims of a genuine token, or undefined. Expiry is the caller's decision (RCPT-003). */
  verify(token: string): ExitClaims | undefined {
    if (token.length > 512) return undefined;
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return undefined;
    const [, kid = '', payload = '', signature = ''] = parts;
    const key = this.verifiers.get(kid);
    if (!key) return undefined;
    let ok: boolean;
    try {
      ok = verify(
        null,
        Buffer.from(`v1.${kid}.${payload}`),
        key,
        Buffer.from(signature, 'base64url'),
      );
    } catch {
      return undefined;
    }
    if (!ok) return undefined;
    try {
      const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        j?: unknown;
        b?: unknown;
        e?: unknown;
      };
      const tokenId = typeof body.j === 'string' ? b64ToUuid(body.j) : undefined;
      if (tokenId === undefined || typeof body.b !== 'string' || typeof body.e !== 'number')
        return undefined;
      return { tokenId, branchShort: body.b, expiresAt: new Date(body.e * 1000) };
    } catch {
      return undefined;
    }
  }
}
