import { describe, expect, it } from 'vitest';

import {
  isLate,
  isPaymentQuestion,
  paymentAnswer,
  statusAfterShopperMessage,
  statusAfterStoreReply,
  synonymGroups,
  type OrderState,
} from './support.ts';

describe('payment answers from the real order (HP-04)', () => {
  const states: OrderState[] = [
    'created',
    'pending',
    'paid',
    'failed',
    'exited',
    'refund_requested',
    'awaiting_head_office',
    'refunded',
    'partially_refunded',
    'disputed',
    'chargeback_won',
    'chargeback_lost',
  ];

  it('only says the payment went through once the order is Paid', () => {
    for (const state of states) {
      const said = /went through/.test(paymentAnswer(state, 'LK-00001'));
      const paidOrLater = ![
        'created',
        'pending',
        'failed',
        'disputed',
        'chargeback_won',
        'chargeback_lost',
      ].includes(state);
      expect(said, state).toBe(paidOrLater);
    }
    expect(paymentAnswer('pending', null)).toContain("Don't pay again");
    expect(paymentAnswer('paid', 'LK-00042')).toContain('receipt LK-00042');
  });

  it('recognises payment questions', () => {
    expect(isPaymentQuestion('I was debited twice')).toBe(true);
    expect(isPaymentQuestion('Did my payment go through?')).toBe(true);
    expect(isPaymentQuestion('Where are the toilets?')).toBe(false);
  });
});

describe('synonyms', () => {
  const synonyms = new Map([['debited', ['charged', 'deducted', 'paid twice']]]);

  it('expands a term and its synonyms into one group', () => {
    expect(synonymGroups('I was CHARGED twice!', synonyms)).toEqual([
      ['was'],
      ['charged', 'debited', 'deducted', 'paid twice'],
      ['twice'],
    ]);
    expect(synonymGroups('debited', synonyms)[0]).toEqual([
      'debited',
      'charged',
      'deducted',
      'paid twice',
    ]);
  });
});

describe('ticket status (HP-11, HP-12)', () => {
  it('a shopper message reopens; a store reply starts work', () => {
    expect(statusAfterShopperMessage('resolved')).toBe('in_progress');
    expect(statusAfterShopperMessage('waiting_for_shopper')).toBe('in_progress');
    expect(statusAfterShopperMessage('new')).toBe('new');
    expect(statusAfterStoreReply('new')).toBe('in_progress');
    expect(statusAfterStoreReply('waiting_for_shopper')).toBe('waiting_for_shopper');
  });

  it('is late when nobody has replied by the due time', () => {
    const due = new Date('2026-12-01T10:15:00Z');
    const now = new Date('2026-12-01T10:16:00Z');
    expect(isLate({ status: 'new', firstRepliedAt: null, firstReplyDueAt: due }, now)).toBe(true);
    expect(
      isLate(
        { status: 'new', firstRepliedAt: new Date('2026-12-01T10:05:00Z'), firstReplyDueAt: due },
        now,
      ),
    ).toBe(false);
    expect(isLate({ status: 'resolved', firstRepliedAt: null, firstReplyDueAt: due }, now)).toBe(
      false,
    );
  });
});
