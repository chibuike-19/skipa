import type { PosProduct } from '@skipa/domain/pos';
import { describe, expect, it } from 'vitest';

import type { SyncedProduct } from './repo.ts';
import { planSync, type SyncState } from './sync.ts';

const LK = 'branch-lk';
const IK = 'branch-ik';
const DRINKS = 'cat-drinks';

function pos(overrides: Partial<PosProduct> = {}): PosProduct {
  return {
    posProductId: 'P-1',
    barcode: '4006381333931',
    name: 'Malt drink 33 cl',
    department: 'DRINKS',
    branchCode: 'LK',
    priceKobo: 40_000,
    stockQty: 10,
    active: true,
    variablePrice: false,
    soldByWeight: false,
    ...overrides,
  };
}

const stored: SyncedProduct = {
  id: 'prod-1',
  posProductId: 'P-1',
  barcode: '4006381333931',
  name: 'Malt drink 33 cl',
  posDepartment: 'DRINKS',
  categoryId: 'cat-custom',
  variablePrice: false,
  soldByWeight: false,
  deletedInPos: false,
};

function state(overrides: Partial<SyncState> = {}): SyncState {
  return {
    products: [],
    prices: [],
    mappings: new Map([['DRINKS', DRINKS]]),
    branches: new Map([
      ['LK', LK],
      ['IK', IK],
    ]),
    ...overrides,
  };
}

let n = 0;
const options = { strictBarcode: true, newId: () => `new-${String(++n)}` };
const rows = (...products: PosProduct[]) => products.map((product, i) => ({ row: i + 2, product }));

describe('planSync', () => {
  it('creates a new product in its mapped category, with a price per branch and history', () => {
    const plan = planSync(
      state(),
      rows(pos(), pos({ branchCode: 'IK', priceKobo: 41_000 })),
      options,
    );
    expect(plan.products).toHaveLength(1);
    expect(plan.products[0]).toMatchObject({ posProductId: 'P-1', categoryId: DRINKS });
    const id = plan.products[0]?.id;
    expect(plan.prices).toEqual([
      { branchId: LK, productId: id, priceKobo: 40_000, stockQty: 10 },
      { branchId: IK, productId: id, priceKobo: 41_000, stockQty: 10 },
    ]);
    expect(plan.history).toHaveLength(2);
    expect(plan).toMatchObject({ seen: 2, changed: 1, errors: [] });
    expect(new Set(plan.branchIds)).toEqual(new Set([LK, IK]));
  });

  it("keeps the store's category and refreshes an unchanged price without history", () => {
    const plan = planSync(
      state({
        products: [stored],
        prices: [{ branchId: LK, productId: 'prod-1', priceKobo: 40_000, stockQty: 10 }],
      }),
      rows(pos()),
      options,
    );
    expect(plan.products).toEqual([]);
    expect(plan.prices).toEqual([
      { branchId: LK, productId: 'prod-1', priceKobo: 40_000, stockQty: 10 },
    ]);
    expect(plan.history).toEqual([]);
    expect(plan.changed).toBe(0);
  });

  it('records a price change, and counts a stock change without history', () => {
    const s = state({
      products: [stored],
      prices: [{ branchId: LK, productId: 'prod-1', priceKobo: 40_000, stockQty: 10 }],
    });
    const priced = planSync(s, rows(pos({ priceKobo: 45_000 })), options);
    expect(priced.history).toEqual([{ branchId: LK, productId: 'prod-1', priceKobo: 45_000 }]);
    expect(priced.changed).toBe(1);
    const stocked = planSync(s, rows(pos({ stockQty: 0 })), options);
    expect(stocked.history).toEqual([]);
    expect(stocked.changed).toBe(1);
  });

  it('marks inactive products deleted in the POS and keeps till-only fields untouched', () => {
    const plan = planSync(state({ products: [stored] }), rows(pos({ active: false })), options);
    expect(plan.products).toEqual([{ ...stored, deletedInPos: true }]);
  });

  it('places products of unmapped departments nowhere', () => {
    const plan = planSync(state(), rows(pos({ department: 'GARDEN' })), options);
    expect(plan.products[0]?.categoryId).toBeNull();
  });

  it('keeps no branch price for variable-price items without one', () => {
    const plan = planSync(state(), rows(pos({ priceKobo: 0, variablePrice: true })), options);
    expect(plan.products[0]).toMatchObject({ variablePrice: true });
    expect(plan.prices).toEqual([]);
  });

  it('rejects bad rows with their line and applies the rest', () => {
    const plan = planSync(
      state(),
      rows(
        pos({ barcode: '4006381333932' }),
        pos({ posProductId: 'P-2', branchCode: 'ZZ' }),
        pos({ posProductId: 'P-3', barcode: null }),
        pos({ posProductId: 'P-3', barcode: null }),
      ),
      options,
    );
    expect(plan.errors).toEqual([
      { row: 2, posProductId: 'P-1', error: 'barcode check digit is wrong' },
      { row: 3, posProductId: 'P-2', error: 'no branch with code ZZ' },
      { row: 5, posProductId: 'P-3', error: 'pos_product_id P-3 appears twice for branch LK' },
    ]);
    expect(plan.products.map((p) => p.posProductId)).toEqual(['P-3']);
    // API connectors only need the stored format.
    const loose = planSync(state(), rows(pos({ barcode: '4006381333932' })), {
      ...options,
      strictBarcode: false,
    });
    expect(loose.errors).toEqual([]);
  });

  it('refuses a barcode that belongs to another live product', () => {
    const plan = planSync(
      state({ products: [stored] }),
      rows(
        pos({ posProductId: 'P-9' }),
        pos({ posProductId: 'P-10', barcode: '73513537' }),
        pos({ posProductId: 'P-11', barcode: '73513537' }),
      ),
      options,
    );
    expect(plan.errors.map((e) => e.error)).toEqual([
      'barcode 4006381333931 already belongs to product P-1',
      'barcode 73513537 already belongs to product P-10',
    ]);
    // A product removed in the POS frees its barcode.
    const freed = planSync(
      state({ products: [{ ...stored, deletedInPos: true }] }),
      rows(pos({ posProductId: 'P-9' })),
      options,
    );
    expect(freed.errors).toEqual([]);
  });

  it('only lets a manager change their own branches', () => {
    const plan = planSync(state(), rows(pos(), pos({ branchCode: 'IK' })), {
      ...options,
      allowedBranchIds: new Set([LK]),
    });
    expect(plan.errors).toEqual([
      { row: 3, posProductId: 'P-1', error: 'branch IK is not one of yours' },
    ]);
  });
});
