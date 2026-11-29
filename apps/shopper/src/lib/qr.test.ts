import { describe, expect, it } from 'vitest';

import { parseStoreQr } from './qr.ts';

describe('parseStoreQr', () => {
  it('takes the code from the entrance sign URL or a bare code', () => {
    expect(parseStoreQr('https://shop.skipa.ng/q/QR-ADU-LKI-01')).toBe('QR-ADU-LKI-01');
    expect(parseStoreQr('https://shop.staging.skipa.ng/q/QR-HBR-VIC-01/')).toBe('QR-HBR-VIC-01');
    expect(parseStoreQr(' QR-ADU-IKJ-01 ')).toBe('QR-ADU-IKJ-01');
  });

  it('refuses anything else', () => {
    expect(parseStoreQr('https://example.com/pay?to=me')).toBeNull();
    expect(parseStoreQr('https://shop.skipa.ng/q/../admin')).toBeNull();
    expect(parseStoreQr('QR-adu-lki-01')).toBeNull();
    expect(parseStoreQr('hello')).toBeNull();
  });
});
