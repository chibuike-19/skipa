// Help and support rules (PRD 9.2, HP-01–15, AD §6.12). Pure: no I/O.
//
// The help chat matches a typed question to an FAQ (Postgres full-text search + trigram + synonyms,
// done by the API). For payment questions about a real order, the answer comes from that order's
// state, never from a canned FAQ, and never claims a payment went through before it is Paid (HP-04).
// Payment, refund and exit topics always offer "Message store support" (HP-07).

export type TicketStatus = 'new' | 'in_progress' | 'waiting_for_shopper' | 'resolved';
export type TicketCategory = 'payment' | 'refund' | 'wrong_price' | 'exit' | 'app' | 'other';

/** AD §6.12: at or above this the chat answers; below it, it offers support (HP-05). */
export const MATCH_THRESHOLD = 0.35;

/** Store statuses the dashboard may set (TicketPatch); `new` is only ever the first status. */
export const STORE_STATUSES: readonly TicketStatus[] = [
  'in_progress',
  'waiting_for_shopper',
  'resolved',
];

/** HP-11: a shopper writing on a resolved ticket reopens it. */
export function statusAfterShopperMessage(status: TicketStatus): TicketStatus {
  return status === 'resolved'
    ? 'in_progress'
    : status === 'waiting_for_shopper'
      ? 'in_progress'
      : status;
}

/** A store reply (not an internal note) moves a new ticket into progress. */
export function statusAfterStoreReply(status: TicketStatus): TicketStatus {
  return status === 'new' ? 'in_progress' : status;
}

/** HP-12: no first reply by the due time, and not resolved. */
export function isLate(
  ticket: { status: TicketStatus; firstRepliedAt: Date | null; firstReplyDueAt: Date },
  now: Date,
): boolean {
  return (
    ticket.status !== 'resolved' &&
    ticket.firstRepliedAt === null &&
    ticket.firstReplyDueAt.getTime() < now.getTime()
  );
}

const PAYMENT_WORDS =
  /\b(pay|paid|paying|payment|payments|charge|charged|debit|debited|deducted|money|card|transfer|ussd|receipt|bank|refund|refunded|twice|double)\b/i;

/** Whether a typed question is about paying (HP-04). */
export function isPaymentQuestion(query: string): boolean {
  return PAYMENT_WORDS.test(query);
}

export type OrderState =
  | 'created'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'exited'
  | 'refund_requested'
  | 'awaiting_head_office'
  | 'refunded'
  | 'partially_refunded'
  | 'disputed'
  | 'chargeback_won'
  | 'chargeback_lost';

/**
 * HP-04: the answer to a payment question about this order, from its real state. Only `paid` and
 * later states say the payment went through.
 */
export function paymentAnswer(state: OrderState, receiptNumber: string | null): string {
  const receipt = receiptNumber === null ? 'your receipt' : `receipt ${receiptNumber}`;
  switch (state) {
    case 'created':
      return "You haven't paid for this order yet, so nothing has been charged.";
    case 'pending':
      return "We're still confirming this payment with Paystack. Don't pay again: your receipt shows here as soon as it's confirmed.";
    case 'failed':
      return "This payment didn't go through, so the order isn't paid. If money left your account, message the store and we'll check it with Paystack.";
    case 'paid':
    case 'exited':
      return `Your payment went through. You can see ${receipt} in the app.`;
    case 'refund_requested':
    case 'awaiting_head_office':
      return `Your payment went through and you've asked for a refund. The store is looking at it; you'll see its answer on ${receipt}.`;
    case 'refunded':
    case 'partially_refunded':
      return `Your payment went through and the store has recorded paying you back. The details are on ${receipt}.`;
    case 'disputed':
      return 'Your bank is looking into this payment. The store and Paystack will hear from your bank.';
    case 'chargeback_won':
    case 'chargeback_lost':
      return "Your bank's review of this payment is finished. Message the store if anything is still wrong.";
  }
}

/**
 * Query terms with their synonyms (faq_synonyms), as groups: a group matches an FAQ when any of
 * its words does. "debited" → {debited, charged, deducted, paid twice}.
 */
export function synonymGroups(
  query: string,
  synonyms: ReadonlyMap<string, readonly string[]>,
): string[][] {
  const words = query
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
  const reverse = new Map<string, string>();
  for (const [term, list] of synonyms) for (const s of list) reverse.set(s.toLowerCase(), term);
  const groups: string[][] = [];
  const seen = new Set<string>();
  for (const word of words) {
    if (seen.has(word)) continue;
    seen.add(word);
    const term = synonyms.has(word) ? word : reverse.get(word);
    const group = new Set([word]);
    if (term !== undefined) {
      group.add(term);
      for (const s of synonyms.get(term) ?? []) group.add(s.toLowerCase());
    }
    groups.push([...group]);
  }
  return groups;
}
