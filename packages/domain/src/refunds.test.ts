import { describe, expect, it } from 'vitest';

import {
  canDecide,
  initialStatus,
  needsHeadOffice,
  orderStatusAfterDecline,
  orderStatusForOpenRefund,
  paymentRecordProblem,
} from './refunds.ts';

const THRESHOLD = 2_000_000; // ₦20,000

describe('head office threshold (PY-08)', () => {
  it('needs head office only above the threshold', () => {
    expect(needsHeadOffice(2_000_000, THRESHOLD)).toBe(false);
    expect(needsHeadOffice(2_000_001, THRESHOLD)).toBe(true);
    expect(initialStatus(1_500_000, THRESHOLD)).toBe('requested');
    expect(initialStatus(2_500_000, THRESHOLD)).toBe('awaiting_head_office');
  });

  it('a refund waiting for head office is decided by head office only', () => {
    expect(canDecide('requested', 'store_manager')).toBe(true);
    expect(canDecide('requested', 'head_office_admin')).toBe(true);
    expect(canDecide('awaiting_head_office', 'store_manager')).toBe(false);
    expect(canDecide('awaiting_head_office', 'head_office_admin')).toBe(true);
    for (const status of ['approved', 'declined', 'paid'] as const) {
      expect(canDecide(status, 'store_manager')).toBe(false);
      expect(canDecide(status, 'head_office_admin')).toBe(false);
    }
  });
});

describe('recording the payment (PY-10, PAY-023)', () => {
  const requestedAt = new Date('2026-12-01T10:00:00Z');
  const now = new Date('2026-12-01T14:00:00Z');
  const at = (iso: string) => new Date(iso);

  it('needs a reference for a bank transfer', () => {
    expect(
      paymentRecordProblem(
        { method: 'bank_transfer', paidAt: at('2026-12-01T12:00:00Z') },
        { requestedAt, now },
      ),
    ).toBe('reference_required');
    expect(
      paymentRecordProblem(
        { method: 'bank_transfer', paidAt: at('2026-12-01T12:00:00Z'), reference: '  ' },
        { requestedAt, now },
      ),
    ).toBe('reference_required');
    expect(
      paymentRecordProblem(
        { method: 'bank_transfer', paidAt: at('2026-12-01T12:00:00Z'), reference: 'NIP-123' },
        { requestedAt, now },
      ),
    ).toBeNull();
    expect(
      paymentRecordProblem(
        { method: 'cash', paidAt: at('2026-12-01T12:00:00Z') },
        { requestedAt, now },
      ),
    ).toBeNull();
  });

  it('refuses a payment date in the future or before the request', () => {
    expect(
      paymentRecordProblem(
        { method: 'cash', paidAt: at('2026-12-01T15:00:00Z') },
        { requestedAt, now },
      ),
    ).toBe('paid_in_future');
    expect(
      paymentRecordProblem(
        { method: 'cash', paidAt: at('2026-11-30T10:00:00Z') },
        { requestedAt, now },
      ),
    ).toBe('paid_before_request');
    // A few minutes of clock difference is fine.
    expect(
      paymentRecordProblem(
        { method: 'cash', paidAt: at('2026-12-01T14:03:00Z') },
        { requestedAt, now },
      ),
    ).toBeNull();
  });
});

describe('order status (AD §6.4)', () => {
  it('follows the open refund and returns on decline', () => {
    expect(orderStatusForOpenRefund('requested')).toBe('refund_requested');
    expect(orderStatusForOpenRefund('approved')).toBe('refund_requested');
    expect(orderStatusForOpenRefund('awaiting_head_office')).toBe('awaiting_head_office');
    expect(orderStatusAfterDecline(true)).toBe('exited');
    expect(orderStatusAfterDecline(false)).toBe('paid');
  });
});
