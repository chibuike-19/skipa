import { describe, expect, it } from 'vitest';

import { isPosRowError, posProductProblem, type PosProduct } from './pos.ts';

const good: PosProduct = {
  posProductId: 'P-1',
  barcode: '4006381333931',
  name: 'Malt drink 33 cl',
  department: 'DRINKS',
  branchCode: 'LK',
  priceKobo: 40_000,
  stockQty: 12,
  active: true,
  variablePrice: false,
  soldByWeight: false,
};
const strict = { strictBarcode: true };
const loose = { strictBarcode: false };

describe('posProductProblem', () => {
  it('accepts a complete product', () => {
    expect(posProductProblem(good, strict)).toBeNull();
    expect(posProductProblem({ ...good, barcode: null, stockQty: null }, strict)).toBeNull();
  });

  it('checks the GS1 check digit only when strict', () => {
    const bad = { ...good, barcode: '4006381333932' };
    expect(posProductProblem(bad, strict)).toBe('barcode check digit is wrong');
    expect(posProductProblem(bad, loose)).toBeNull();
    expect(posProductProblem({ ...good, barcode: '12345' }, loose)).toBe(
      'barcode must be 8, 12 or 13 digits',
    );
  });

  it('rejects empty or oversized identity fields', () => {
    expect(posProductProblem({ ...good, posProductId: ' ' }, strict)).toBe(
      'pos_product_id is empty',
    );
    expect(posProductProblem({ ...good, posProductId: 'x'.repeat(65) }, strict)).toMatch(/64/);
    expect(posProductProblem({ ...good, name: '' }, strict)).toBe('name is empty');
    expect(posProductProblem({ ...good, name: 'x'.repeat(201) }, strict)).toMatch(/200/);
    expect(posProductProblem({ ...good, branchCode: 'lk' }, strict)).toMatch(/branch_code/);
  });

  it('allows a zero price only for variable-price items', () => {
    expect(posProductProblem({ ...good, priceKobo: 0 }, strict)).toBe('price is zero');
    expect(posProductProblem({ ...good, priceKobo: 0, variablePrice: true }, strict)).toBeNull();
    expect(posProductProblem({ ...good, priceKobo: -1 }, strict)).toBe(
      'price is not a valid amount',
    );
    expect(posProductProblem({ ...good, priceKobo: 1.5 }, strict)).toBe(
      'price is not a valid amount',
    );
    expect(posProductProblem({ ...good, priceKobo: 100_000_001 }, strict)).toMatch(/1,000,000/);
  });

  it('rejects negative or fractional stock', () => {
    expect(posProductProblem({ ...good, stockQty: -1 }, strict)).toMatch(/stock_qty/);
    expect(posProductProblem({ ...good, stockQty: 0.5 }, strict)).toMatch(/stock_qty/);
    expect(posProductProblem({ ...good, stockQty: 0 }, strict)).toBeNull();
  });
});

describe('isPosRowError', () => {
  it('tells row errors from products', () => {
    expect(isPosRowError({ row: 3, error: 'x' })).toBe(true);
    expect(isPosRowError(good)).toBe(false);
  });
});
