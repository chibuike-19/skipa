// Refund rules (AD-07, AD §6.4, PRD PY-07, PY-08, PY-10, SH-22, SH-32). Refunds happen outside
// Skipa: the shopper (or the store) asks, the store decides (head office above the threshold),
// the store pays the shopper itself, and a manager records that payment here. Skipa never calls
// Paystack's refund API and its fee is not reversed (AD-08).
//
//   requested ──approve──▶ approved ──record payment──▶ paid
//   awaiting_head_office ──approve (head office)──▶ approved
//   requested | awaiting_head_office ──decline──▶ declined
//
// Pure: no I/O. The API enforces these; the dashboards can use them to show the right buttons.

export type RefundStatus = 'requested' | 'awaiting_head_office' | 'approved' | 'declined' | 'paid';
export type RefundMethod = 'cash' | 'bank_transfer' | 'card_reversal' | 'other';
export type RefundReason =
  'charged_twice' | 'wrong_price' | 'item_missing' | 'changed_mind' | 'did_not_leave' | 'other';

/** Order states a refund can be asked for in (AD §6.4: paid or exited, no live refund). */
export const REFUNDABLE_ORDER_STATUSES = ['paid', 'exited'] as const;

/** PY-08: above the branch's threshold (₦20,000 by default) head office decides. */
export function needsHeadOffice(amountKobo: number, thresholdKobo: number): boolean {
  return amountKobo > thresholdKobo;
}

/** The status a new refund starts in. */
export function initialStatus(amountKobo: number, thresholdKobo: number): RefundStatus {
  return needsHeadOffice(amountKobo, thresholdKobo) ? 'awaiting_head_office' : 'requested';
}

export type Decider = 'store_manager' | 'head_office_admin';

/**
 * Who may approve or decline a refund in this status. A refund waiting for head office is decided
 * by head office only; head office may also decide ordinary ones.
 */
export function canDecide(status: RefundStatus, role: Decider): boolean {
  if (status === 'requested') return true;
  if (status === 'awaiting_head_office') return role === 'head_office_admin';
  return false;
}

export interface PaymentRecord {
  method: RefundMethod;
  paidAt: Date;
  reference?: string | undefined;
}

export type PaymentRecordProblem = 'reference_required' | 'paid_in_future' | 'paid_before_request';

/**
 * PY-10: a refund reaches `paid` only with a method and a date, and a reference for bank transfers
 * (PAY-023). The date is when the store paid the shopper: not in the future, not before the
 * request (a few minutes of clock difference allowed).
 */
export function paymentRecordProblem(
  record: PaymentRecord,
  context: { requestedAt: Date; now: Date },
): PaymentRecordProblem | null {
  const SKEW_MS = 5 * 60_000;
  if (record.method === 'bank_transfer' && (record.reference ?? '').trim() === '')
    return 'reference_required';
  if (record.paidAt.getTime() > context.now.getTime() + SKEW_MS) return 'paid_in_future';
  if (record.paidAt.getTime() < context.requestedAt.getTime() - SKEW_MS)
    return 'paid_before_request';
  return null;
}

/** The order status while a refund is open (AD §6.4). */
export function orderStatusForOpenRefund(
  status: RefundStatus,
): 'refund_requested' | 'awaiting_head_office' {
  return status === 'awaiting_head_office' ? 'awaiting_head_office' : 'refund_requested';
}

/** The order goes back to where it was when its refund is declined (AD §6.4). */
export function orderStatusAfterDecline(exited: boolean): 'paid' | 'exited' {
  return exited ? 'exited' : 'paid';
}

/** refunds.record_reminder (PY-07, PAY-022): approved but not recorded after 24 h / 48 h. */
export const RECORD_REMINDER_HOURS = { manager: 24, headOffice: 48 } as const;
