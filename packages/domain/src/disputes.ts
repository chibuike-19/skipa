// Chargebacks (PRD PY-09, AD §6.4, §6.6, AD-09). Paystack tells us a shopper's bank disputes a
// charge; Skipa answers automatically with evidence within the 16-hour window for Nigerian
// merchants. If the chargeback is lost (or accepted), the store owes the amount: a receivable is
// recorded and Skipa's chargeback reserve is debited. Pure: no I/O.
//
//   open ──evidence sent──▶ evidence_submitted ──bank reviewing──▶ awaiting_bank ──▶ won | lost
//   open ──deadline passed or accepted──▶ accepted

export type DisputeStatus =
  'open' | 'evidence_submitted' | 'awaiting_bank' | 'won' | 'lost' | 'accepted';

/** Paystack Nigeria's response window when Paystack gives no due date (AD §6.6). */
export const RESPONSE_WINDOW_HOURS = 16;
/** PY-09: PAY-012 if evidence is not in 2 h after the dispute opened; critical 8 h before the deadline. */
export const EVIDENCE_LATE_AFTER_HOURS = 2;
export const DEADLINE_CRITICAL_HOURS = 8;

export const FINAL_STATUSES: readonly DisputeStatus[] = ['won', 'lost', 'accepted'];

export function isFinal(status: DisputeStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

/** Money is lost to the shopper's bank: the store owes it (AD-09). */
export function isLoss(status: DisputeStatus): boolean {
  return status === 'lost' || status === 'accepted';
}

/**
 * Paystack's dispute state → ours. Paystack statuses: awaiting-merchant-feedback, pending,
 * awaiting-bank-feedback, resolved, archived; resolutions: merchant-accepted, declined (and the
 * automatic forms). To be confirmed in the sandbox (AD §6.6, docs/paystack-sandbox-findings.md).
 *
 * A dispute never goes backwards: once evidence is in, "awaiting merchant feedback" keeps
 * `evidence_submitted`; a final status is never reopened.
 */
export function statusFromPaystack(
  paystack: { status: string; resolution: string | null },
  current: DisputeStatus | null,
): DisputeStatus {
  if (current !== null && isFinal(current)) return current;
  const resolution = (paystack.resolution ?? '').toLowerCase();
  const status = paystack.status.toLowerCase();
  if (status === 'resolved' || status === 'archived' || resolution !== '') {
    if (resolution.includes('declined')) return 'won';
    if (resolution.includes('accepted'))
      // We contested and the bank sided with the shopper: lost. We never answered: accepted.
      return current === 'evidence_submitted' || current === 'awaiting_bank' ? 'lost' : 'accepted';
    if (status === 'resolved' || status === 'archived')
      return current === 'evidence_submitted' || current === 'awaiting_bank' ? 'lost' : 'accepted';
  }
  if (status === 'awaiting-bank-feedback') return 'awaiting_bank';
  if (current === 'evidence_submitted' || current === 'awaiting_bank') return current;
  return 'open';
}

/** The order's status for a dispute (AD §6.4). */
export function orderStatusFor(
  status: DisputeStatus,
): 'disputed' | 'chargeback_won' | 'chargeback_lost' {
  if (status === 'won') return 'chargeback_won';
  if (isLoss(status)) return 'chargeback_lost';
  return 'disputed';
}

/** Order states a dispute can arrive on (money was taken). */
export const DISPUTABLE_ORDER_STATUSES = [
  'paid',
  'exited',
  'refund_requested',
  'awaiting_head_office',
  'refunded',
] as const;

export type DeadlineAlert = 'late' | 'critical';

/**
 * disputes.deadline_watch: which PAY-012 alert an open dispute without evidence needs now.
 * `late` 2 h after it opened, `critical` once fewer than 8 h remain (or the deadline passed).
 */
export function deadlineAlert(
  dispute: {
    status: DisputeStatus;
    createdAt: Date;
    dueAt: Date;
    evidenceSubmittedAt: Date | null;
  },
  now: Date,
): DeadlineAlert | null {
  if (dispute.status !== 'open' || dispute.evidenceSubmittedAt !== null) return null;
  const HOUR = 3_600_000;
  if (dispute.dueAt.getTime() - now.getTime() < DEADLINE_CRITICAL_HOURS * HOUR) return 'critical';
  if (now.getTime() - dispute.createdAt.getTime() >= EVIDENCE_LATE_AFTER_HOURS * HOUR)
    return 'late';
  return null;
}

/** Due date: Paystack's, else 16 hours after the dispute opened. */
export function dueAt(paystackDueAt: string | null | undefined, openedAt: Date): Date {
  const parsed = paystackDueAt ? new Date(paystackDueAt) : null;
  return parsed && !Number.isNaN(parsed.getTime())
    ? parsed
    : new Date(openedAt.getTime() + RESPONSE_WINDOW_HOURS * 3_600_000);
}

export type ReserveEntryType = 'top_up' | 'chargeback_debit' | 'recovery_credit' | 'adjustment';

/**
 * Manual reserve entries (super admin): top-ups and recoveries add money; adjustments may go
 * either way but not be zero. Chargeback debits come only from lost disputes.
 */
export function reserveEntryProblem(
  type: Exclude<ReserveEntryType, 'chargeback_debit'>,
  amountKobo: number,
): 'must_be_positive' | 'must_not_be_zero' | null {
  if (!Number.isInteger(amountKobo)) return 'must_not_be_zero';
  if (type === 'adjustment') return amountKobo === 0 ? 'must_not_be_zero' : null;
  return amountKobo > 0 ? null : 'must_be_positive';
}
