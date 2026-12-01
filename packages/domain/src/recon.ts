// Reconciliation rules (PRD 12.5, PO-07, PO-08, PY-13, AD §6.8). Pure: no I/O.
//
// Every order paid on a WAT business day is matched three ways: Skipa's receipt, the sale in the
// store's POS and the line in Paystack's settlement to the store's subaccount. A match needs the
// POS sale with the same total, and the settlement line with the same amount whose Skipa share is
// the order's platform fee (± ₦1 for rounding). Anything else is a reconciliation item with a
// cause, unless it may still arrive: postings and file imports until the end of the next day,
// payouts until 2 business days after the sale.
import { addWatDays, type WatDate } from './time.ts';

export type ReconCause =
  | 'pos_missing'
  | 'pos_amount_mismatch'
  | 'payout_missing'
  | 'payout_amount_mismatch'
  | 'fee_split_mismatch'
  | 'duplicate_charge'
  | 'price_mismatch'
  | 'refund_not_recorded'
  | 'refund_not_posted'
  | 'unknown_settlement_line';

/** Skipa's share may differ from the order's fee by this much (rounding at Paystack). */
export const FEE_SPLIT_TOLERANCE_KOBO = 100;
/** Business days Paystack has to pay out before a missing payout is an item. */
export const PAYOUT_BUSINESS_DAYS = 2;
/** An approved refund not recorded as paid after this long is an item (AD §6.8). */
export const REFUND_RECORD_MS = 24 * 60 * 60 * 1000;

/**
 * What Paystack charges on a local transaction, for reconciliation only (AD §6.6): 1.5% + ₦100,
 * the ₦100 waived under ₦2,500, capped at ₦2,000. Half up to the kobo.
 */
export function expectedPaystackFeeKobo(amountKobo: number): number {
  const percent = Math.floor((amountKobo * 15 + 500) / 1_000);
  const flat = amountKobo < 250_000 ? 0 : 10_000;
  return Math.min(percent + flat, 200_000);
}

function isWeekend(date: WatDate): boolean {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/** `days` business days (Mon–Fri) after `date`. Public holidays are not known here. */
export function addBusinessDays(date: WatDate, days: number): WatDate {
  let current = date;
  let left = days;
  while (left > 0) {
    current = addWatDays(current, 1);
    if (!isWeekend(current)) left -= 1;
  }
  return current;
}

/** The last WAT day on which a payout for sales on `date` is still on time. */
export function payoutDueBy(date: WatDate): WatDate {
  return addBusinessDays(date, PAYOUT_BUSINESS_DAYS);
}

export type PostingState = 'pending' | 'failed' | 'exported' | 'posted' | 'confirmed' | 'dead';

export interface OrderEvidence {
  totalKobo: number;
  platformFeeKobo: number;
  hasReceipt: boolean;
  /** The sale's POS posting, if it was ever queued. */
  posting: { status: PostingState; totalKobo: number } | null;
  /** The order's line in a Paystack settlement, if one arrived. */
  settlement: { amountKobo: number; skipaShareKobo: number } | null;
  /** Past the end of the day after the sale: an unposted sale is now missing. */
  posLate: boolean;
  /** Past the payout due date: a missing settlement line is now missing. */
  payoutLate: boolean;
}

export interface OrderMatch {
  receiptOk: boolean;
  posOk: boolean;
  paystackOk: boolean;
  /** Still waiting on the POS or Paystack, and not yet late. */
  waiting: { pos: boolean; payout: boolean };
  problems: { cause: ReconCause; detail: string }[];
}

const naira = (kobo: number) =>
  `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** One order's three-way match (AD §6.8). Each problem becomes its own item. */
export function matchOrder(o: OrderEvidence): OrderMatch {
  const problems: OrderMatch['problems'] = [];
  const waiting = { pos: false, payout: false };

  let posOk = false;
  const p = o.posting;
  if (p && (p.status === 'posted' || p.status === 'confirmed')) {
    if (p.totalKobo === o.totalKobo) posOk = true;
    else
      problems.push({
        cause: 'pos_amount_mismatch',
        detail: `POS has ${naira(p.totalKobo)}, the receipt ${naira(o.totalKobo)}`,
      });
  } else if (p && p.status !== 'dead' && !o.posLate) {
    waiting.pos = true;
  } else {
    problems.push({
      cause: 'pos_missing',
      detail: !p
        ? 'No POS sale was queued'
        : p.status === 'dead'
          ? 'The POS did not accept the sale'
          : p.status === 'exported'
            ? 'The sales file with this sale has not been confirmed as imported'
            : 'The sale has not reached the POS',
    });
  }

  let paystackOk = false;
  const s = o.settlement;
  if (s) {
    const amountOk = s.amountKobo === o.totalKobo;
    const feeOk = Math.abs(s.skipaShareKobo - o.platformFeeKobo) <= FEE_SPLIT_TOLERANCE_KOBO;
    if (!amountOk)
      problems.push({
        cause: 'payout_amount_mismatch',
        detail: `Paystack settled ${naira(s.amountKobo)} for a ${naira(o.totalKobo)} receipt`,
      });
    if (!feeOk)
      problems.push({
        cause: 'fee_split_mismatch',
        detail: `Skipa's share was ${naira(s.skipaShareKobo)}, the fee is ${naira(o.platformFeeKobo)}`,
      });
    paystackOk = amountOk && feeOk;
  } else if (!o.payoutLate) {
    waiting.payout = true;
  } else {
    problems.push({
      cause: 'payout_missing',
      detail: 'Paystack has not paid this sale out within 2 business days',
    });
  }

  return { receiptOk: o.hasReceipt, posOk, paystackOk, waiting, problems };
}

/**
 * The payout report's arithmetic (PO-08): sales − Paystack fees − Skipa fee − chargebacks = payout.
 * Refunds the store paid itself are shown beside it, never inside (AD-07).
 */
export function payoutKobo(r: {
  salesKobo: number;
  paystackFeesKobo: number;
  skipaFeeKobo: number;
  chargebacksKobo: number;
}): number {
  return r.salesKobo - r.paystackFeesKobo - r.skipaFeeKobo - r.chargebacksKobo;
}

// ---- monthly billing (SA-08, AD-08) ---------------------------------------------------------------

export type BillingStatus = 'matched' | 'mismatch' | 'pilot_no_fee';

/**
 * A store's month: the fee Skipa expected on its settled sales (the orders' own fee, never
 * reversed by refunds, AD-08) against Skipa's share Paystack split. Each payment may be off by ₦1
 * for rounding, but one payment off by more is a mismatch however small against the month. No
 * fee expected and none split is a pilot month.
 */
export function billingStatus(input: {
  feeExpectedKobo: number;
  feeSplitKobo: number;
  transactions: number;
  /** Payments whose Skipa share differs from their fee by more than ₦1. */
  paymentsOff: number;
}): BillingStatus {
  if (input.feeExpectedKobo === 0 && input.feeSplitKobo === 0) return 'pilot_no_fee';
  if (input.paymentsOff > 0) return 'mismatch';
  const tolerance = FEE_SPLIT_TOLERANCE_KOBO * input.transactions;
  return Math.abs(input.feeExpectedKobo - input.feeSplitKobo) <= tolerance ? 'matched' : 'mismatch';
}

/** The calendar month before the one `date` falls in, as its first day ('2026-11-01'). */
export function previousMonth(date: WatDate): WatDate {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const year = m === 1 ? y - 1 : y;
  const month = m === 1 ? 12 : m - 1;
  return `${String(year)}-${String(month).padStart(2, '0')}-01` as WatDate;
}
