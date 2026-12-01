// Help and support (HP-01–14, SH-27): FAQ matching for the Need help chat, store tickets with their
// messages, and the support rating. Tickets opened in the tab belong to this device, so guests see
// theirs too; the seeded ones belong to the signed-in shopper. `ticket-replied`: the store answers
// a new ticket about 5 s after it opens.
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import {
  branchById,
  CATALOGUE_CATEGORIES,
  fixtures,
  SHOPPER_TICKETS,
  SKIPA_FAQS,
  STAFF,
} from '../seed.ts';
import * as db from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
/** A seeded inbox ticket at Lekki (seedStoreTickets). */
const STORE_TICKET = '0193a1f2-0000-7000-8000-0000000a7001';

/** The signed-in dashboard user when the store app is calling, else null (a shopper). */
function staffCaller(request: Request): { name: string; branchIds: readonly string[] } | null {
  const client = request.headers.get('X-Skipa-Client') ?? '';
  if (!client.startsWith('store/') || !db.auth.isSignedIn('store')) return null;
  return db.auth.storeUser();
}

const LK = fixtures.checkIn.branch.branchId;
export const STORE_REPLY_AFTER_MS = 5_000;

/** The seeded tickets' conversations. */
const SEEDED: Record<string, db.MockMessage[]> = {
  [SHOPPER_TICKETS[0].id]: [
    msg('a1', 'shopper', 'My payment is taking long and I was debited.', '2026-11-29T13:40:00Z'),
    msg(
      'a2',
      'store',
      'Hi Ada, we can see your payment came through. Your receipt is ready on the Receipts tab now. Sorry for the wait!',
      '2026-11-29T13:52:00Z',
      'Bisi K.',
    ),
  ],
  [SHOPPER_TICKETS[1].id]: [
    msg('b1', 'shopper', 'I was charged twice for the same basket.', '2026-11-25T09:30:00Z'),
    msg(
      'b2',
      'store',
      'Thanks, we are checking with the bank.',
      '2026-11-25T10:05:00Z',
      'Kunle A.',
    ),
  ],
  [SHOPPER_TICKETS[2].id]: [
    msg('c1', 'shopper', 'Do you sell baby formula on Skipa?', '2026-10-24T14:02:00Z'),
    msg('c2', 'store', 'Yes, all of it. Happy shopping!', '2026-10-24T15:20:00Z', 'Bisi K.'),
  ],
};

function msg(
  n: string,
  authorType: db.MockMessage['authorType'],
  body: string,
  createdAt: string,
  authorName?: string,
): db.MockMessage {
  return {
    id: `0193a1f2-7777-7000-8000-${n.padStart(12, '0')}`,
    authorType,
    body,
    createdAt,
    ...(authorName === undefined ? {} : { authorName }),
  };
}

const seeded = (id: string) => SHOPPER_TICKETS.find((t) => t.id === id);

/** Store FAQs for a branch: what can be scanned, and where the service desk is. */
function storeFaqs(branchId: string) {
  const seed = branchById(branchId);
  if (seed === undefined) return [];
  const sections = CATALOGUE_CATEGORIES.filter((c) => c.active)
    .map((c) => c.name.toLowerCase())
    .join(', ');
  const b = seed.branch;
  return [
    {
      id: `0193a1f2-9999-7000-8000-${seed.code === 'LK' ? '0000000000a1' : seed.code === 'IK' ? '0000000000a2' : '0000000000b1'}`,
      question: 'What can I scan here?',
      answer: `At ${b.storeName} ${b.branchName} you can scan ${sections}. Anything else, pay at the till.`,
    },
    {
      id: `0193a1f2-9999-7000-8000-${seed.code === 'LK' ? '0000000000c1' : seed.code === 'IK' ? '0000000000c2' : '0000000000d1'}`,
      question: 'Where is the customer service desk?',
      answer: b.serviceDesk,
    },
  ];
}

const PAYMENT_WORDS = /\b(pay|paid|payment|charged|debit|debited|confirm|money)\b/;

function paymentAnswer(status: string, total: string): string {
  if (status === 'created' || status === 'pending')
    return `Your payment of ${total} is still being confirmed by Paystack. Please don’t pay again. Most confirm within 2 minutes; I’ll update you here.`;
  if (status === 'failed')
    return 'That payment didn’t go through, so you weren’t charged. You can try again from your cart.';
  return `Your payment of ${total} is confirmed. Your receipt is in the app.`;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);

export const supportMocks: MockDefinition[] = [
  mock(
    'matchFaq',
    async ({ request }) => {
      const body = await readJson<{
        query?: string;
        screen?: string;
        branchId?: string | null;
        orderId?: string | null;
      }>(request);
      const query = (body?.query ?? '').toLowerCase();
      if (query.trim() === '') return apiError('SYS-400', 'query is required');
      const order = typeof body?.orderId === 'string' ? db.getOrder(body.orderId) : undefined;
      if (order !== undefined && PAYMENT_WORDS.test(query)) {
        const total = `₦${(order.totalKobo / 100).toLocaleString('en-NG')}`;
        return json({
          matched: true,
          faqId: null,
          answer: paymentAnswer(order.status, total),
          confidence: 0.9,
          offerSupport: true,
          paymentState: order.status,
        });
      }
      const faqs = [
        ...(typeof body?.branchId === 'string' ? storeFaqs(body.branchId) : []),
        ...SKIPA_FAQS,
      ];
      const asked = new Set(words(query));
      let best: { faq: (typeof faqs)[number]; score: number } | null = null;
      for (const faq of faqs) {
        const w = words(faq.question);
        const score = w.filter((x) => asked.has(x)).length / Math.max(1, w.length);
        if (best === null || score > best.score) best = { faq, score };
      }
      if (best !== null && best.score >= 0.5)
        return json({
          matched: true,
          faqId: best.faq.id,
          answer: best.faq.answer,
          confidence: Math.round(best.score * 100) / 100,
          offerSupport: false,
        });
      return json({
        matched: false,
        faqId: null,
        answer: null,
        confidence: 0.2,
        offerSupport: true,
      });
    },
    [
      { body: { query: 'What can I scan here?', screen: 'scan', branchId: LK } },
      { body: { query: 'Can I return the torch tomorrow?', screen: 'receipt' } },
    ],
  ),

  mock(
    'createTicket',
    async ({ request }) => {
      const body = await readJson<{
        branchId?: string;
        orderId?: string | null;
        category?: string;
        message?: string;
        clientRequestId?: string;
      }>(request);
      if (
        typeof body?.branchId !== 'string' ||
        typeof body.message !== 'string' ||
        typeof body.clientRequestId !== 'string'
      )
        return apiError('SYS-400', 'branchId, message and clientRequestId are required');
      const seed = branchById(body.branchId);
      if (seed === undefined) return apiError('SYS-404', 'unknown branch');
      const ticket = db.createTicket({
        branchId: body.branchId,
        storeName: `${seed.branch.storeName} ${seed.branch.branchName}`,
        code: seed.code,
        orderId: body.orderId ?? null,
        category: body.category ?? 'other',
        message: body.message,
        clientRequestId: body.clientRequestId,
      });
      if (getScenario() === 'ticket-replied')
        db.later(STORE_REPLY_AFTER_MS, () => {
          db.storeReplies(
            ticket.id,
            'Hi, thanks for your message. We’re looking at it now and will update you here.',
          );
        });
      return json(ticket, 201);
    },
    [
      {
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f5' },
        body: {
          branchId: LK,
          orderId: null,
          category: 'payment',
          message: 'My payment is taking long',
          clientRequestId: '0193a1f2-0000-7000-8000-0000000000c2',
        },
      },
    ],
  ),

  mock(
    'listTicketMessages',
    ({ params, request }) => {
      const id = params.ticketId ?? '';
      const staff = staffCaller(request);
      if (staff !== null) {
        const found = db.storeSupport.get(id);
        if (found === undefined || !staff.branchIds.includes(found.ticket.branchId))
          return apiError('SYS-404', 'unknown ticket');
        return json(db.ticketMessages(id) ?? []);
      }
      const mine = db.ticketMessages(id);
      // Shoppers never see the store's internal notes.
      if (mine !== undefined) return json(mine.filter((m) => m.internalNote !== true));
      if (seeded(id) !== undefined && db.auth.isSignedIn('shopper')) return json(SEEDED[id] ?? []);
      return apiError('SYS-404', 'unknown ticket');
    },
    [
      { params: { ticketId: SHOPPER_TICKETS[0].id } },
      { params: { ticketId: STORE_TICKET }, headers: AS_STORE, signIn: MANAGER },
    ],
  ),

  mock(
    'postTicketMessage',
    async ({ params, request }) => {
      const id = params.ticketId ?? '';
      const body = await readJson<{
        body?: string;
        clientMessageId?: string;
        internalNote?: boolean;
      }>(request);
      if (typeof body?.body !== 'string' || typeof body.clientMessageId !== 'string')
        return apiError('SYS-400', 'body and clientMessageId are required');
      if (body.body.trim() === '') return apiError('SYS-400', 'the message is empty');
      const staff = staffCaller(request);
      if (staff !== null) {
        const found = db.storeSupport.get(id);
        if (found === undefined || !staff.branchIds.includes(found.ticket.branchId))
          return apiError('SYS-404', 'unknown ticket');
        const m = db.storeSupport.message(
          id,
          { name: staff.name, body: body.body.trim(), internal: body.internalNote === true },
          body.clientMessageId,
        );
        return m === undefined ? apiError('SYS-500', 'message not stored') : json(m, 201);
      }
      if (body.internalNote === true)
        return apiError('SYS-400', 'internal notes are for the store');
      if (db.getTicket(id) === undefined && seeded(id) === undefined)
        return apiError('SYS-404', 'unknown ticket');
      const m = db.addMessage(id, { authorType: 'shopper', body: body.body }, body.clientMessageId);
      return m === undefined ? apiError('SYS-500', 'message not stored') : json(m, 201);
    },
    [
      {
        params: { ticketId: SHOPPER_TICKETS[0].id },
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f6' },
        body: { body: 'Thank you!', clientMessageId: '0193a1f2-0000-7000-8000-0000000000c3' },
      },
      {
        params: { ticketId: STORE_TICKET },
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000000f7' },
        signIn: MANAGER,
        body: {
          body: 'Checked Paystack: still confirming.',
          clientMessageId: '0193a1f2-0000-7000-8000-0000000000c4',
          internalNote: true,
        },
      },
    ],
  ),

  mock(
    'rateSupport',
    async ({ params, request }) => {
      const body = await readJson<{ score?: number }>(request);
      const score = body?.score;
      if (typeof score !== 'number' || score < 1 || score > 5)
        return apiError('SYS-400', 'score must be 1–5');
      const id = params.ticketId ?? '';
      if (!db.rateTicket(id, score) && seeded(id) === undefined)
        return apiError('SYS-404', 'unknown ticket');
      return empty(204);
    },
    [{ params: { ticketId: SHOPPER_TICKETS[2].id }, body: { score: 5 } }],
  ),
];

export { storeFaqs };
