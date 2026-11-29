import { randomInt } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  blockShape,
  drawRandomCheck,
  expectedWeightGrams,
  flagReasons,
  newBlock,
  RANDOM_RATES,
  type BlockState,
  type FlagRules,
  type PlanItem,
} from './exit.ts';

const rules: FlagRules = {
  extraChecks: true,
  priceThreshold: { enabled: true, kobo: 2_500_000 },
  itemCount: { enabled: true, largeBasketItems: 15 },
  basketValue: { enabled: true, kobo: 10_000_000 },
  previousMismatch: true,
};
const item = (over: Partial<PlanItem> = {}): PlanItem => ({
  id: 'i1',
  checkLevel: 'standard',
  extraChecks: false,
  unitPriceKobo: 40_000,
  quantity: 1,
  weightGrams: 330,
  ...over,
});

describe('flagReasons', () => {
  it('is empty for a small ordinary basket', () => {
    expect(flagReasons([item()], rules, { recentMismatch: false })).toEqual([]);
  });

  it('flags extra-checks categories and products, and items at or over the price threshold', () => {
    expect(
      flagReasons(
        [
          item({ id: 'a', checkLevel: 'extra' }),
          item({ id: 'b', extraChecks: true }),
          item({ id: 'c', unitPriceKobo: 2_500_000 }),
        ],
        rules,
        { recentMismatch: false },
      ),
    ).toEqual([
      { rule: 'extra_checks', orderItemId: 'a' },
      { rule: 'extra_checks', orderItemId: 'b' },
      { rule: 'price_threshold', orderItemId: 'c' },
    ]);
  });

  it('flags large baskets by count and value, and a recent mismatch', () => {
    expect(
      flagReasons([item({ quantity: 16, unitPriceKobo: 700_000 })], rules, {
        recentMismatch: true,
      }).map((r) => r.rule),
    ).toEqual(['item_count', 'basket_value', 'previous_mismatch']);
  });

  it('ignores switched-off rules', () => {
    const off: FlagRules = {
      extraChecks: false,
      priceThreshold: { enabled: false, kobo: 1 },
      itemCount: { enabled: false, largeBasketItems: 0 },
      basketValue: { enabled: false, kobo: 0 },
      previousMismatch: false,
    };
    expect(flagReasons([item({ checkLevel: 'extra' })], off, { recentMismatch: true })).toEqual([]);
  });

  it('works out the expected weight', () => {
    expect(expectedWeightGrams([item({ quantity: 2 }), item({ weightGrams: 1000 })])).toBe(1660);
  });
});

describe('random checks (EX-07, EX-11, 6.6 AC)', () => {
  it('shapes blocks to the rate', () => {
    expect(RANDOM_RATES.map((r) => blockShape(r))).toEqual([
      { size: 200, picks: 2 },
      { size: 100, picks: 2 },
      { size: 40, picks: 2 },
      { size: 20, picks: 2 },
      { size: 40, picks: 6 },
      { size: 10, picks: 2 },
    ]);
  });

  it('picks distinct positions inside the block', () => {
    for (let n = 0; n < 200; n++) {
      const positions = newBlock(15, randomInt);
      expect(new Set(positions).size).toBe(6);
      expect(positions.every((p) => p >= 0 && p < 40)).toBe(true);
    }
  });

  it.each(RANDOM_RATES)('keeps 1,000 receipts within 1 pp of %i%%', (rate) => {
    for (let run = 0; run < 50; run++) {
      // Start part-way through a block, as a real branch would be.
      let state: BlockState | undefined;
      for (let i = randomInt(0, 200); i > 0; i--)
        state = drawRandomCheck(state, rate, randomInt).state;
      let selected = 0;
      for (let i = 0; i < 1_000; i++) {
        const draw = drawRandomCheck(state, rate, randomInt);
        state = draw.state;
        if (draw.selected) selected++;
      }
      expect(Math.abs(selected / 10 - rate)).toBeLessThanOrEqual(1);
    }
  });

  it('starts a new block when the rate changes', () => {
    let state = drawRandomCheck(undefined, 5, randomInt).state;
    expect(state).toMatchObject({ rate: 5, size: 40, next: 1 });
    state = drawRandomCheck(state, 20, randomInt).state;
    expect(state).toMatchObject({ rate: 20, size: 10, next: 1 });
  });
});
