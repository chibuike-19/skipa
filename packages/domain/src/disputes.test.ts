import { describe, expect, it } from 'vitest';

import {
  deadlineAlert,
  dueAt,
  isLoss,
  orderStatusFor,
  reserveEntryProblem,
  statusFromPaystack,
} from './disputes.ts';

describe('Paystack dispute state → ours', () => {
  const ps = (status: string, resolution: string | null = null) => ({ status, resolution });

  it('opens, waits for the bank, and resolves', () => {
    expect(statusFromPaystack(ps('awaiting-merchant-feedback'), null)).toBe('open');
    expect(statusFromPaystack(ps('pending'), null)).toBe('open');
    expect(statusFromPaystack(ps('awaiting-bank-feedback'), 'evidence_submitted')).toBe(
      'awaiting_bank',
    );
    expect(statusFromPaystack(ps('resolved', 'declined'), 'awaiting_bank')).toBe('won');
    expect(statusFromPaystack(ps('resolved', 'merchant-accepted'), 'awaiting_bank')).toBe('lost');
  });

  it('a dispute we never answered and that resolves against us is accepted, not lost', () => {
    expect(statusFromPaystack(ps('resolved', 'merchant-accepted'), 'open')).toBe('accepted');
    expect(statusFromPaystack(ps('resolved', 'auto-accepted'), null)).toBe('accepted');
  });

  it('never goes backwards', () => {
    expect(statusFromPaystack(ps('awaiting-merchant-feedback'), 'evidence_submitted')).toBe(
      'evidence_submitted',
    );
    expect(statusFromPaystack(ps('awaiting-merchant-feedback'), 'won')).toBe('won');
    expect(statusFromPaystack(ps('resolved', 'declined'), 'lost')).toBe('lost');
  });

  it('maps to the order and to losses (AD-09)', () => {
    expect(orderStatusFor('open')).toBe('disputed');
    expect(orderStatusFor('awaiting_bank')).toBe('disputed');
    expect(orderStatusFor('won')).toBe('chargeback_won');
    expect(orderStatusFor('lost')).toBe('chargeback_lost');
    expect(orderStatusFor('accepted')).toBe('chargeback_lost');
    expect(isLoss('accepted')).toBe(true);
    expect(isLoss('won')).toBe(false);
  });
});

describe('deadlines (PY-09)', () => {
  const HOUR = 3_600_000;
  const createdAt = new Date('2026-12-01T08:00:00Z');
  const due = new Date(createdAt.getTime() + 16 * HOUR);
  const at = (hours: number) => new Date(createdAt.getTime() + hours * HOUR);
  const open = {
    status: 'open' as const,
    createdAt,
    dueAt: due,
    evidenceSubmittedAt: null,
  };

  it('is late after 2 h and critical with less than 8 h left', () => {
    expect(deadlineAlert(open, at(1))).toBeNull();
    expect(deadlineAlert(open, at(2))).toBe('late');
    expect(deadlineAlert(open, at(8.5))).toBe('critical');
    expect(deadlineAlert(open, at(20))).toBe('critical');
  });

  it('says nothing once evidence is in', () => {
    expect(
      deadlineAlert({ ...open, status: 'evidence_submitted', evidenceSubmittedAt: at(1) }, at(10)),
    ).toBeNull();
  });

  it('uses Paystack’s due date, else 16 hours', () => {
    expect(dueAt('2026-12-02T00:00:00Z', createdAt).toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(dueAt(null, createdAt).toISOString()).toBe(due.toISOString());
    expect(dueAt('not a date', createdAt).toISOString()).toBe(due.toISOString());
  });
});

describe('reserve entries', () => {
  it('top-ups and recoveries add money; adjustments are not zero', () => {
    expect(reserveEntryProblem('top_up', 100)).toBeNull();
    expect(reserveEntryProblem('top_up', -100)).toBe('must_be_positive');
    expect(reserveEntryProblem('recovery_credit', 0)).toBe('must_be_positive');
    expect(reserveEntryProblem('adjustment', -500)).toBeNull();
    expect(reserveEntryProblem('adjustment', 0)).toBe('must_not_be_zero');
  });
});
