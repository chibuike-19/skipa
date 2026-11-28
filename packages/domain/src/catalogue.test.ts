import { describe, expect, it } from 'vitest';

import {
  allowedCheckLevel,
  catalogueStatus,
  checkLevelFloor,
  isPriceStale,
  isValidBarcode,
  needsExtraChecks,
  readiness,
  type ReadinessInput,
} from './catalogue.ts';

const ready: ReadinessInput = {
  barcode: '6156000231187',
  weightGrams: 350,
  soldByWeight: false,
  variablePrice: false,
  soldThroughSkipa: true,
  categoryActive: true,
  priceStale: false,
};

describe('barcodes', () => {
  it('accepts EAN-13, UPC-A and EAN-8 with valid check digits', () => {
    expect(isValidBarcode('4006381333931')).toBe(true); // EAN-13
    expect(isValidBarcode('036000291452')).toBe(true); // UPC-A
    expect(isValidBarcode('73513537')).toBe(true); // EAN-8
  });

  it('flags the mock fixture barcodes, whose check digits are wrong (progress log, 26 Nov)', () => {
    for (const b of ['6156000231187', '5000213003218', '6154000057038'])
      expect(isValidBarcode(b)).toBe(false);
  });

  it('rejects wrong check digits and lengths', () => {
    expect(isValidBarcode('4006381333932')).toBe(false);
    expect(isValidBarcode('73513538')).toBe(false);
    expect(isValidBarcode('12345')).toBe(false);
    expect(isValidBarcode('40063813339a1')).toBe(false);
  });
});

describe('readiness (CT-04, CT-05, CT-07, 12.4)', () => {
  it('is ready when nothing stops the sale', () => {
    expect(readiness(ready)).toBe('ready');
  });

  it('ac-CT-05: never sells a product with a missing weight, by weight, or variable price', () => {
    expect(readiness({ ...ready, weightGrams: null })).toBe('missing_weight');
    expect(readiness({ ...ready, soldByWeight: true })).toBe('sold_by_weight');
    expect(readiness({ ...ready, variablePrice: true })).toBe('variable_price');
    expect(readiness({ ...ready, barcode: null })).toBe('missing_barcode');
  });

  it('ac-CT-04: never sells a till-only product', () => {
    expect(readiness({ ...ready, soldThroughSkipa: false })).toBe('till_only');
    expect(catalogueStatus('till_only')).toBe('till_only');
  });

  it('reports the product problem before the store choice, and those before a stale price', () => {
    expect(
      readiness({ ...ready, weightGrams: null, soldThroughSkipa: false, priceStale: true }),
    ).toBe('missing_weight');
    expect(readiness({ ...ready, categoryActive: false, priceStale: true })).toBe('category_off');
  });

  it('maps readiness to what the shopper app shows', () => {
    expect(catalogueStatus('ready')).toBe('available');
    expect(catalogueStatus('category_off')).toBe('category_off');
    expect(catalogueStatus('price_stale')).toBe('price_updating');
    for (const r of [
      'missing_weight',
      'missing_barcode',
      'sold_by_weight',
      'variable_price',
    ] as const)
      expect(catalogueStatus(r)).toBe('not_ready');
  });

  it('marks a price stale after the branch setting', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(isPriceStale(new Date('2026-11-27T11:00:00Z'), 24, now)).toBe(true);
    expect(isPriceStale(new Date('2026-11-27T13:00:00Z'), 24, now)).toBe(false);
  });
});

describe('check level floor (CT-03)', () => {
  const alcohol = { kind: 'standard' as const, level: 'extra' as const, floor: 'extra' as const };
  const party = { kind: 'custom' as const, level: 'extra' as const, floor: 'extra' as const };
  const drinks = {
    kind: 'standard' as const,
    level: 'standard' as const,
    floor: 'standard' as const,
  };

  it('ac-CT-03: a custom category with an alcoholic drink is extra checks and cannot be lowered', () => {
    const stout = needsExtraChecks({ extraChecks: false, from: alcohol });
    const malt = needsExtraChecks({ extraChecks: false, from: drinks });
    expect([stout, malt]).toEqual([true, false]);
    const floor = checkLevelFloor({
      currentFloor: 'standard',
      products: [{ needsExtraChecks: malt }, { needsExtraChecks: stout }],
    });
    expect(floor).toBe('extra');
    expect(allowedCheckLevel('standard', floor)).toBe(false);
    expect(allowedCheckLevel('extra', floor)).toBe(true);
  });

  it('is extra for a product marked extra checks, wherever it comes from', () => {
    expect(needsExtraChecks({ extraChecks: true, from: null })).toBe(true);
  });

  it('does not pass extra on from a custom category to ordinary products', () => {
    expect(needsExtraChecks({ extraChecks: false, from: party })).toBe(false);
    expect(needsExtraChecks({ extraChecks: false, from: null })).toBe(false);
  });

  it('stays standard for ordinary products and never goes back down', () => {
    expect(
      checkLevelFloor({ currentFloor: 'standard', products: [{ needsExtraChecks: false }] }),
    ).toBe('standard');
    expect(checkLevelFloor({ currentFloor: 'extra', products: [] })).toBe('extra');
    expect(allowedCheckLevel('standard', 'standard')).toBe(true);
  });
});
