import { describe, expect, it } from 'vitest';

import {
  afterPostingFailure,
  isPosRowError,
  postingDelayMs,
  posProductProblem,
  shiftCloseReport,
  type PosProduct,
  type PosRefund,
  type PosSale,
} from './pos.ts';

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

describe('posting retries (PO-05)', () => {
  const createdAt = new Date('2026-12-02T10:00:00Z');
  const at = (minutes: number) => new Date(createdAt.getTime() + minutes * 60_000);

  it('backs off 1, 2, 5, 10 minutes, then every 10 minutes', () => {
    expect([1, 2, 3, 4, 5, 9, 40].map((n) => postingDelayMs(n) / 60_000)).toEqual([
      1, 2, 5, 10, 10, 10, 10,
    ]);
  });

  it('alerts on the 5th failure only, and keeps retrying', () => {
    const fifth = afterPostingFailure({ failures: 5, retryable: true, createdAt, now: at(20) });
    expect(fifth).toEqual({ status: 'failed', nextAttemptAt: at(30), alert: true });
    expect(
      afterPostingFailure({ failures: 6, retryable: true, createdAt, now: at(30) }).alert,
    ).toBe(false);
  });

  it('stops at once on a rejection the POS will never accept', () => {
    expect(afterPostingFailure({ failures: 1, retryable: false, createdAt, now: at(0) })).toEqual({
      status: 'dead',
      nextAttemptAt: null,
      alert: true,
    });
  });

  it('gives up 24 hours after the posting was queued', () => {
    expect(
      afterPostingFailure({ failures: 150, retryable: true, createdAt, now: at(24 * 60 - 1) })
        .status,
    ).toBe('failed');
    expect(
      afterPostingFailure({ failures: 151, retryable: true, createdAt, now: at(24 * 60) }),
    ).toEqual({ status: 'dead', nextAttemptAt: null, alert: true });
  });
});

describe('shiftCloseReport (PO-06)', () => {
  const line = { posProductId: 'P-1', barcode: null, unitPriceKobo: 50_000 };
  const sale = (n: number, qty: number, channel: 'card' | 'ussd'): PosSale => ({
    idempotencyKey: `sale:${String(n)}`,
    receiptNumber: `R-${String(n)}`,
    branchCode: 'LK',
    tillId: 'SKIPA',
    paidAt: '2026-12-02T10:00:00Z',
    lines: [{ ...line, quantity: qty, lineTotalKobo: qty * 50_000 }],
    totalKobo: qty * 50_000,
    tenders: [{ channel, amountKobo: qty * 50_000, reference: `r${String(n)}` }],
  });
  const refund: PosRefund = {
    idempotencyKey: 'refund:1',
    originalReceiptNumber: 'R-1',
    branchCode: 'LK',
    tillId: 'SKIPA',
    refundedAt: '2026-12-02T12:00:00Z',
    reason: 'refund',
    lines: [{ ...line, quantity: 2, lineTotalKobo: 100_000 }],
    totalKobo: 100_000,
    method: 'cash',
  };

  it('totals sales by channel, refunds and items sold', () => {
    const report = shiftCloseReport({ date: '2026-12-02', branchCode: 'LK', tillId: 'SKIPA' }, [
      sale(1, 2, 'card'),
      sale(2, 1, 'card'),
      sale(3, 3, 'ussd'),
      refund,
    ]);
    expect(report).toEqual({
      date: '2026-12-02',
      branchCode: 'LK',
      tillId: 'SKIPA',
      sales: { count: 3, amountKobo: 300_000 },
      byChannel: [
        { channel: 'card', count: 2, amountKobo: 150_000 },
        { channel: 'bank_transfer', count: 0, amountKobo: 0 },
        { channel: 'ussd', count: 1, amountKobo: 150_000 },
      ],
      refunds: { count: 1, amountKobo: 100_000 },
      itemsSold: 6,
    });
  });
});
