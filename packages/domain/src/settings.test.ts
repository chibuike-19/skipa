import { describe, expect, it } from 'vitest';

import { permissionsForChange, SETTING_RULES, validateSettings } from './settings.ts';

const allOn = { channelCardEnabled: true, channelTransferEnabled: true, channelUssdEnabled: true };

describe('branch settings rules (CS-06)', () => {
  it('accepts values inside the ranges', () => {
    expect(
      validateSettings(
        { cartMaxItems: 30, weightToleranceBps: 300, randomCheckRatePct: 10 },
        allOn,
      ),
    ).toEqual([]);
  });

  it('allows only the six random check rates (EX-11): never below 1%', () => {
    for (const bad of [0, 0.5, 3, 25]) {
      expect(validateSettings({ randomCheckRatePct: bad }, allOn)).toEqual([
        { field: 'randomCheckRatePct', reason: 'not_allowed_rate' },
      ]);
    }
    for (const good of [1, 2, 5, 10, 15, 20])
      expect(validateSettings({ randomCheckRatePct: good }, allOn)).toEqual([]);
  });

  it('reports out-of-range and non-integer values with the range', () => {
    expect(validateSettings({ weightToleranceBps: 10 }, allOn)).toEqual([
      { field: 'weightToleranceBps', reason: 'out_of_range', min: 50, max: 2000 },
    ]);
    expect(validateSettings({ cartMaxValueKobo: 150.5 }, allOn)).toEqual([
      { field: 'cartMaxValueKobo', reason: 'not_an_integer' },
    ]);
  });

  it('keeps at least one payment channel on (PY-11)', () => {
    expect(
      validateSettings(
        { channelCardEnabled: false },
        { channelCardEnabled: false, channelTransferEnabled: false, channelUssdEnabled: false },
      ),
    ).toEqual([{ field: 'channels', reason: 'no_channel' }]);
    expect(
      validateSettings({ channelCardEnabled: false }, { ...allOn, channelCardEnabled: false }),
    ).toEqual([]);
  });

  it('maps each change to the permissions it needs', () => {
    expect(
      permissionsForChange({ randomCheckRatePct: 5, channelUssdEnabled: false }).sort(),
    ).toEqual(['settings.channels.update', 'settings.flagging.update']);
    expect(permissionsForChange({ sessionTimeoutMinutes: 90 })).toEqual(['settings.limits.update']);
  });

  it('includes the schema defaults inside every range', () => {
    const defaults: Record<string, number> = {
      priceThresholdKobo: 2_500_000,
      largeBasketItems: 15,
      basketValueThresholdKobo: 10_000_000,
      weightToleranceBps: 300,
      cartMaxValueKobo: 15_000_000,
      cartMaxItems: 30,
      exitWindowMinutes: 30,
      sessionTimeoutMinutes: 60,
      exitSessionIdleHours: 12,
      refundHeadOfficeThresholdKobo: 2_000_000,
      supportFirstReplyMinutes: 15,
      stalePriceHours: 24,
    };
    for (const [key, value] of Object.entries(defaults)) {
      const rule = SETTING_RULES[key as keyof typeof SETTING_RULES];
      if (rule.kind !== 'int') throw new Error(key);
      expect(value).toBeGreaterThanOrEqual(rule.min);
      expect(value).toBeLessThanOrEqual(rule.max);
    }
  });
});
