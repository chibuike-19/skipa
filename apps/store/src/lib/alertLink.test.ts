import { describe, expect, it } from 'vitest';

import { alertHref } from './alertLink.ts';

describe('alertHref (store dashboard)', () => {
  it('opens the API’s refund and exit links on this app’s screens', () => {
    expect(alertHref('/refunds/rf-1')).toBe('/refunds');
    expect(alertHref('/exit-log?check=0193a1f2-0000-7000-8000-0000000e4821')).toBe(
      '/exit-checks?check=0193a1f2-0000-7000-8000-0000000e4821',
    );
    expect(alertHref('/exit-log?check=chk-1')).toBe('/exit-checks');
    expect(alertHref('/exit-devices')).toBe('/exit-checks');
  });

  it('keeps links that already match, with their query', () => {
    expect(alertHref('/reconciliation?date=2026-12-08')).toBe('/reconciliation?date=2026-12-08');
    expect(alertHref('/reconciliation')).toBe('/reconciliation');
    expect(alertHref('/support/tkt-1')).toBe('/support/tkt-1');
    expect(alertHref('/refunds?tab=record')).toBe('/refunds?tab=record');
  });

  it('follows no link off this app', () => {
    expect(alertHref(null)).toBeNull();
    expect(alertHref('https://evil.example/x')).toBeNull();
    expect(alertHref('//evil.example/x')).toBeNull();
  });
});
