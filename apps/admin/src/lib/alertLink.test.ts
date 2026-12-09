import { describe, expect, it } from 'vitest';

import { alertHref } from './alertLink.ts';

describe('alertHref (super admin)', () => {
  it('opens the API’s store, order, dispute, ticket and setting links on this app’s screens', () => {
    // RECON-001, RECON-003 and POS sync alerts: the store's page, not "can't find that page".
    expect(alertHref('/organisations/0193a1f2-0000-7000-8000-00000000000a')).toBe(
      '/stores/0193a1f2-0000-7000-8000-00000000000a',
    );
    expect(alertHref('/orders/ord-1')).toBe('/transactions/ord-1');
    expect(alertHref('/disputes/dsp-1')).toBe('/disputes');
    expect(alertHref('/support/tkt-1')).toBe('/support');
    expect(alertHref('/config/notifications')).toBe('/config');
  });

  it('keeps links that already match, with their query', () => {
    expect(alertHref('/reconciliation?date=2026-12-08')).toBe('/reconciliation?date=2026-12-08');
    expect(alertHref('/billing?month=2026-12-01')).toBe('/billing?month=2026-12-01');
    expect(alertHref('/errors/PAY-001')).toBe('/errors/PAY-001');
    expect(alertHref('/billing/chargeback-reserve')).toBe('/billing/chargeback-reserve');
  });

  it('follows no link off this app', () => {
    expect(alertHref(null)).toBeNull();
    expect(alertHref(undefined)).toBeNull();
    expect(alertHref('https://evil.example/x')).toBeNull();
    expect(alertHref('//evil.example/x')).toBeNull();
  });
});
