import { describe, expect, it } from 'vitest';

import {
  addBusinessDays,
  billingStatus,
  expectedPaystackFeeKobo,
  matchOrder,
  payoutDueBy,
  payoutKobo,
  previousMonth,
  type OrderEvidence,
} from './recon.ts';
import { parseWatDate } from './time.ts';

const base: OrderEvidence = {
  totalKobo: 500_000,
  platformFeeKobo: 10_000,
  hasReceipt: true,
  posting: { status: 'posted', totalKobo: 500_000 },
  settlement: { amountKobo: 500_000, skipaShareKobo: 10_000 },
  posLate: false,
  payoutLate: false,
};

describe('expectedPaystackFeeKobo', () => {
  it('is 1.5% + ₦100, waived under ₦2,500, capped at ₦2,000', () => {
    expect(expectedPaystackFeeKobo(200_000)).toBe(3_000); // ₦2,000 → ₦30
    expect(expectedPaystackFeeKobo(250_000)).toBe(13_750); // ₦2,500 → ₦37.50 + ₦100
    expect(expectedPaystackFeeKobo(10_000_000)).toBe(160_000); // ₦100,000 → ₦1,600
    expect(expectedPaystackFeeKobo(20_000_000)).toBe(200_000); // ₦200,000 → capped at ₦2,000
    expect(expectedPaystackFeeKobo(33)).toBe(0); // half up: 0.495 kobo
    expect(expectedPaystackFeeKobo(34)).toBe(1);
  });
});

describe('business days', () => {
  it('skips weekends', () => {
    expect(addBusinessDays(parseWatDate('2026-12-03'), 2)).toBe('2026-12-07'); // Thu → Mon
    expect(payoutDueBy(parseWatDate('2026-12-05'))).toBe('2026-12-08'); // Sat → Tue
    expect(payoutDueBy(parseWatDate('2026-12-01'))).toBe('2026-12-03');
  });
});

describe('matchOrder (AD §6.8)', () => {
  it('matches a sale in the POS and settled with the fee split', () => {
    expect(matchOrder(base)).toEqual({
      receiptOk: true,
      posOk: true,
      paystackOk: true,
      waiting: { pos: false, payout: false },
      problems: [],
    });
    // ± ₦1 rounding on Skipa's share is fine.
    expect(
      matchOrder({ ...base, settlement: { amountKobo: 500_000, skipaShareKobo: 10_100 } }).problems,
    ).toEqual([]);
  });

  it('waits for the POS and the payout until they are late', () => {
    const early = matchOrder({
      ...base,
      posting: { status: 'exported', totalKobo: 500_000 },
      settlement: null,
    });
    expect(early.waiting).toEqual({ pos: true, payout: true });
    expect(early.problems).toEqual([]);
    const late = matchOrder({
      ...base,
      posting: { status: 'exported', totalKobo: 500_000 },
      settlement: null,
      posLate: true,
      payoutLate: true,
    });
    expect(late.problems.map((p) => p.cause)).toEqual(['pos_missing', 'payout_missing']);
  });

  it('a dead or never-queued posting is missing at once', () => {
    expect(
      matchOrder({ ...base, posting: { status: 'dead', totalKobo: 500_000 } }).problems[0]?.cause,
    ).toBe('pos_missing');
    expect(matchOrder({ ...base, posting: null }).problems[0]?.cause).toBe('pos_missing');
  });

  it('lists each mismatch as its own problem', () => {
    const m = matchOrder({
      ...base,
      posting: { status: 'confirmed', totalKobo: 450_000 },
      settlement: { amountKobo: 490_000, skipaShareKobo: 0 },
    });
    expect(m.problems.map((p) => p.cause)).toEqual([
      'pos_amount_mismatch',
      'payout_amount_mismatch',
      'fee_split_mismatch',
    ]);
    expect(m.posOk || m.paystackOk).toBe(false);
  });
});

describe('payoutKobo (PO-08)', () => {
  it('is sales minus Paystack fees, Skipa fee and chargebacks', () => {
    expect(
      payoutKobo({
        salesKobo: 1_000_000,
        paystackFeesKobo: 25_000,
        skipaFeeKobo: 20_000,
        chargebacksKobo: 50_000,
      }),
    ).toBe(905_000);
  });
});

describe('monthly billing (SA-08)', () => {
  it('matches within ₦1 per transaction, flags the rest, and knows a pilot month', () => {
    expect(
      billingStatus({ feeExpectedKobo: 0, feeSplitKobo: 0, transactions: 40, paymentsOff: 0 }),
    ).toBe('pilot_no_fee');
    expect(
      billingStatus({
        feeExpectedKobo: 100_000,
        feeSplitKobo: 99_700,
        transactions: 3,
        paymentsOff: 0,
      }),
    ).toBe('matched');
    expect(
      billingStatus({
        feeExpectedKobo: 100_000,
        feeSplitKobo: 99_600,
        transactions: 3,
        paymentsOff: 0,
      }),
    ).toBe('mismatch');
    expect(
      billingStatus({ feeExpectedKobo: 0, feeSplitKobo: 500, transactions: 1, paymentsOff: 1 }),
    ).toBe('mismatch');
    // One payment with no share is a mismatch even inside ₦1 × 500 payments.
    expect(
      billingStatus({
        feeExpectedKobo: 1_000_000,
        feeSplitKobo: 998_000,
        transactions: 500,
        paymentsOff: 1,
      }),
    ).toBe('mismatch');
  });

  it('finds the month before', () => {
    expect(previousMonth(parseWatDate('2026-12-01'))).toBe('2026-11-01');
    expect(previousMonth(parseWatDate('2027-01-01'))).toBe('2026-12-01');
  });
});
