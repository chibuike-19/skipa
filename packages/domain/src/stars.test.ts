import { describe, expect, it } from 'vitest';

import { DEFAULT_RULES, earnsStars, reversalFor, rulesProblem, starsForVisit } from './stars.ts';

describe('stars (ST-01, ST-03, ST-06)', () => {
  it('a clear or matching exit earns; a mismatch or abandoned check does not', () => {
    expect(earnsStars('clear')).toBe(true);
    expect(earnsStars('match')).toBe(true);
    expect(earnsStars('mismatch')).toBe(false);
    expect(earnsStars('abandoned')).toBe(false);
    expect(earnsStars(null)).toBe(false);
  });

  it('caps a store’s stars per day', () => {
    expect(starsForVisit(DEFAULT_RULES, 0)).toBe(1);
    expect(starsForVisit(DEFAULT_RULES, 1)).toBe(0);
    const generous = { ...DEFAULT_RULES, perVisit: 2, dailyCapPerStore: 3 };
    expect(starsForVisit(generous, 4)).toBe(2);
    expect(starsForVisit(generous, 5)).toBe(1);
    expect(starsForVisit(generous, 6)).toBe(0);
  });

  it('reverses only what an order still holds', () => {
    expect(reversalFor(1)).toBe(-1);
    expect(reversalFor(0)).toBe(0);
  });

  it('accepts small whole numbers and keeps tiers off (ST-10)', () => {
    expect(rulesProblem({ perVisit: 1, dailyCapPerStore: 1, tiersEnabled: false })).toBeNull();
    expect(rulesProblem({ perVisit: 0, dailyCapPerStore: 1, tiersEnabled: false })).toBe(
      'per_visit',
    );
    expect(rulesProblem({ perVisit: 1, dailyCapPerStore: 11, tiersEnabled: false })).toBe(
      'daily_cap',
    );
    expect(rulesProblem({ perVisit: 1, dailyCapPerStore: 1, tiersEnabled: true })).toBe(
      'tiers_off',
    );
  });
});
