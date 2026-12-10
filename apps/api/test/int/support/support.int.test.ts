// Help and support (PRD 9.2, M4 AC): a support message reaches the branch inbox within 10 s with
// the order details attached (9.3); a store reply reaches the shopper's Support tab and their email;
// the chatbot answers payment questions from the real order state and offers support when unsure
// (HP-04, HP-05); late first replies go to head office (HP-12); store FAQs (HP-02, HP-15).
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import pg from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';

import { NOTIFY_CHANNEL } from '../../../src/platform/realtime.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
const tag = randomBytes(3).toString('hex');
let qrCode = '';
let product = '';
const ids = { manager: '', headOffice: '', superAdmin: '', otherHeadOffice: '' };
let headOfficeEmail = '';
const PRICE = 60_000;
const ALWAYS_OPEN = Object.fromEntries(
  ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '23:59']]]),
);

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}
const dev = (device: string) => ({ 'x-skipa-device': device });
const key = () => ({ 'idempotency-key': randomUUID() });

/** A session on the test clock (other tests move the clock past idle timeouts). */
async function signedIn(userId: string, surface: 'store' | 'admin') {
  const { headers } = await staffSession(h.sql, userId, surface);
  await h.sql.query(
    `UPDATE sessions SET last_seen_at = $2, absolute_expires_at = $2::timestamptz + interval '1 day'
      WHERE subject_id = $1`,
    [userId, h.clock.now()],
  );
  return headers;
}

interface Ticket {
  id: string;
  ticketNumber: string;
  status: string;
  branchId: string;
  orderId: string | null;
  context?: {
    order: { orderNumber: string; status: string; payments: { reference: string }[] } | null;
  };
  unreadForShopper?: boolean;
  rating?: number | null;
  subject?: string;
  lastMessagePreview?: string | null;
  firstRepliedAt?: string | null;
  escalatedAt?: string | null;
  escalatedToHeadOfficeAt?: string | null;
  shopperLabel?: string;
}
interface Message {
  id: string;
  authorType: string;
  body: string;
  internalNote?: boolean;
}
interface Match {
  matched: boolean;
  faqId: string | null;
  answer: string | null;
  confidence: number;
  offerSupport: boolean;
  paymentState: string | null;
}

/** An order at the branch; `pay` makes it Paid, otherwise it stays pending at Paystack. */
async function order(pay: boolean) {
  await h.sql.query(`UPDATE branch_products SET price_synced_at = $1`, [h.clock.now()]);
  const device = await h.device();
  const ci = await h.post('/v1/check-ins', { qrCode }, dev(device));
  const created = await h.post(
    '/v1/orders',
    {
      sessionId: ci.json<{ sessionId: string }>().sessionId,
      channel: 'card',
      items: [{ productId: product, quantity: 1, expectedUnitPriceKobo: PRICE }],
    },
    { ...dev(device), ...key() },
  );
  const orderId = created.json<{ id: string }>().id;
  const attempt = await h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { ...dev(device), ...key() },
  );
  const { attemptId, reference } = attempt.json<{ attemptId: string; reference: string }>();
  if (pay) {
    h.paystack.settle(reference, 'success', { amountKobo: PRICE });
    expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('paid');
  }
  return { device, orderId, reference };
}

function createTicket(device: string, body: Record<string, unknown>) {
  return h.post(
    '/v1/support/tickets',
    {
      branchId: fx.branch,
      category: 'payment',
      message: 'Help',
      clientRequestId: randomUUID(),
      ...body,
    },
    { ...dev(device), ...key() },
  );
}

const ask = (device: string, body: Record<string, unknown>) =>
  h.post('/v1/help/match', { screen: 'store', branchId: fx.branch, ...body }, dev(device));

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `support-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true, opening_hours = $2 WHERE id = $1`, [
    fx.branch,
    JSON.stringify(ALWAYS_OPEN),
  ]);
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}SP-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
     VALUES ($1, $2, $3, 'Main entrance')`,
    [fx.org, fx.branch, qrCode],
  );
  const { id: cat } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Bakery ${tag}`],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
     VALUES ($1, $2, $3, true)`,
    [fx.branch, cat, fx.org],
  );
  ({ id: product } = await one<{ id: string }>(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id, weight_grams)
     VALUES ($1, $2, $3, 'Agege bread', $4, 400) RETURNING id`,
    [fx.org, `P-${randomUUID()}`, `615${String(randomInt(0, 1e9)).padStart(10, '0')}`, cat],
  ));
  await h.sql.query(
    `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty,
       price_synced_at)
     VALUES ($1, $2, $3, $4, 50, now())`,
    [fx.branch, product, fx.org, PRICE],
  );
  await h.sql.query(
    `INSERT INTO faq_synonyms (term, synonyms) VALUES ('charged', '{debited,deducted}')
     ON CONFLICT (term) DO NOTHING`,
  );
  ids.manager = (await fx.user('store_manager')).id;
  const ho = await fx.user('head_office_admin');
  ids.headOffice = ho.id;
  headOfficeEmail = ho.email;
  ids.superAdmin = (await fx.user('super_admin', 'active', null)).id;
  const other = await staffFixture(h.sql, `support-other-${tag}`);
  ids.otherHeadOffice = (await other.user('head_office_admin')).id;
});

describe('store FAQs (HP-02)', () => {
  it('head office writes them; managers read; other stores cannot touch them', async () => {
    const ho = await signedIn(ids.headOffice, 'store');
    const created = await h.post(
      '/v1/store/faqs',
      {
        question: `Can I bring my own bags? ${tag}`,
        answer: 'Yes. Scan your items and pack them into your own bags.',
        keywords: ['Bags', 'bag', 'nylon'],
      },
      ho,
    );
    expect(created.statusCode).toBe(201);
    const faq = created.json<{ id: string; keywords: string[]; active: boolean }>();
    expect(faq).toMatchObject({ keywords: ['bags', 'bag', 'nylon'], active: true });

    const manager = await signedIn(ids.manager, 'store');
    const listed = await h.get('/v1/store/faqs', manager);
    expect(listed.json<{ id: string }[]>().map((f) => f.id)).toContain(faq.id);
    expect(
      (await h.post('/v1/store/faqs', { question: 'Manager FAQ?', answer: 'No.' }, manager))
        .statusCode,
    ).toBe(403);

    const other = await signedIn(ids.otherHeadOffice, 'store');
    const theirs = await h.app.inject({
      method: 'PUT',
      url: `/v1/store/faqs/${faq.id}`,
      headers: other,
      payload: { question: 'Hijacked?', answer: 'Hijacked.' },
    });
    expect(theirs.statusCode).toBe(404);

    const edited = await h.app.inject({
      method: 'PUT',
      url: `/v1/store/faqs/${faq.id}`,
      headers: ho,
      payload: {
        question: `Can I bring my own bags? ${tag}`,
        answer: 'Yes, any bag you like.',
        keywords: ['bags'],
      },
    });
    expect(edited.json<{ answer: string }>().answer).toBe('Yes, any bag you like.');
    const audits = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit.audit_log WHERE target_id = $1`,
      [faq.id],
    );
    expect(audits.n).toBe(2);
  });
});

describe('a different answer at one branch (gap 26)', () => {
  it('head office sets branch answers; shoppers at that branch get them', async () => {
    const ho = await signedIn(ids.headOffice, 'store');
    const { id: ikeja } = await one<{ id: string }>(
      `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
       VALUES ($1, $2, 'Ikeja GRA', '1 Street', 'Ikeja', 'live') RETURNING id`,
      [fx.org, 'GRA'],
    );
    const base = {
      question: `Where can I leave my bicycle ${tag}`,
      answer: 'At the bike rack in front.',
      keywords: ['bicycle', 'bike'],
      screens: ['store'],
    };
    const own = 'At this branch, lock it to the rail by the bank next door.';
    const created = await h.post(
      '/v1/store/faqs',
      { ...base, branchAnswers: [{ branchId: fx.branch, answer: own }] },
      ho,
    );
    expect(created.statusCode).toBe(201);
    const faq = created.json<{ id: string; branchAnswers: unknown[] }>();
    expect(faq.branchAnswers).toEqual([{ branchId: fx.branch, answer: own }]);

    const device = await h.device();
    const here = (
      await ask(device, { query: `where can I leave my bicycle ${tag}` })
    ).json<Match>();
    expect(here).toMatchObject({ faqId: faq.id, answer: own });
    const there = (
      await ask(device, { query: `where can I leave my bicycle ${tag}`, branchId: ikeja })
    ).json<Match>();
    expect(there).toMatchObject({ faqId: faq.id, answer: 'At the bike rack in front.' });
    const suggested = (
      await h.get(`/v1/help/faqs?screen=store&branchId=${fx.branch}`, dev(device))
    ).json<{ id: string; answer: string; branchAnswers?: unknown }[]>();
    const shown = suggested.find((f) => f.id === faq.id);
    expect(shown?.answer).toBe(own);
    expect(shown).not.toHaveProperty('branchAnswers');

    // Only this store's branches, each once, with a real answer; never on platform FAQs.
    const other = await staffFixture(h.sql, `support-ba-${tag}`);
    for (const branchAnswers of [
      [{ branchId: other.branch, answer: 'Elsewhere.' }],
      [
        { branchId: fx.branch, answer: 'One answer.' },
        { branchId: fx.branch, answer: 'Two answers.' },
      ],
      [{ branchId: fx.branch, answer: '  ' }],
    ]) {
      const res = await h.put(`/v1/store/faqs/${faq.id}`, { ...base, branchAnswers }, ho);
      expect(res.statusCode).toBe(400);
    }
    const admin = await signedIn(ids.superAdmin, 'admin');
    expect(
      (
        await h.post(
          '/v1/admin/faqs',
          { ...base, branchAnswers: [{ branchId: fx.branch, answer: own }] },
          admin,
        )
      ).statusCode,
    ).toBe(400);

    // Omitted keeps them; an empty list removes them. The store list shows them.
    await h.put(`/v1/store/faqs/${faq.id}`, { ...base, answer: 'Out front.' }, ho);
    const listed = async () =>
      (await h.get('/v1/store/faqs', ho))
        .json<{ id: string; branchAnswers?: unknown[] }[]>()
        .find((f) => f.id === faq.id)?.branchAnswers;
    expect(await listed()).toEqual([{ branchId: fx.branch, answer: own }]);
    await h.put(`/v1/store/faqs/${faq.id}`, { ...base, branchAnswers: [] }, ho);
    expect(await listed()).toEqual([]);
    expect(
      (await ask(device, { query: `where can I leave my bicycle ${tag}` })).json<Match>().answer,
    ).toBe('At the bike rack in front.');
  });
});

describe('the help chat (HP-01, HP-04, HP-05, HP-15)', () => {
  it('matches a typed question to the store’s FAQ, with synonyms', async () => {
    const ho = await signedIn(ids.headOffice, 'store');
    const bags = (
      await h.post(
        '/v1/store/faqs',
        {
          question: `Where do I return trolleys ${tag}`,
          answer: 'By the exit.',
          keywords: ['trolley'],
        },
        ho,
      )
    ).json<{ id: string }>();
    const twice = (
      await h.post(
        '/v1/store/faqs',
        {
          question: `Charged twice for one shop ${tag}`,
          answer: 'Message the store from your receipt.',
          keywords: ['twice', 'double'],
          offerSupport: true,
        },
        ho,
      )
    ).json<{ id: string }>();
    const device = await h.device();

    const trolley = (await ask(device, { query: 'where to return the trolley?' })).json<Match>();
    expect(trolley).toMatchObject({ matched: true, faqId: bags.id, answer: 'By the exit.' });
    expect(trolley.confidence).toBeGreaterThanOrEqual(0.35);

    // "debited" finds the FAQ about being charged; a money topic always offers support (HP-07).
    const debited = (await ask(device, { query: 'I was debited twice' })).json<Match>();
    expect(debited).toMatchObject({ matched: true, faqId: twice.id, offerSupport: true });

    // HP-15: another store's FAQ is not used; unsure → offer support (HP-05).
    const elsewhere = (
      await ask(device, { query: 'trolley', branchId: null, screen: 'home' })
    ).json<Match>();
    expect(elsewhere.faqId).not.toBe(bags.id);
    const unsure = (await ask(device, { query: 'qwzx blorp' })).json<Match>();
    expect(unsure).toMatchObject({ matched: false, answer: null, offerSupport: true });
  });

  it('ac-HP-04: answers payment questions from the real order state, never claiming success early', async () => {
    const pending = await order(false);
    const waiting = (
      await ask(pending.device, { query: 'did my payment go through?', orderId: pending.orderId })
    ).json<Match>();
    expect(waiting).toMatchObject({ matched: true, paymentState: 'pending', offerSupport: true });
    expect(waiting.answer).toContain("Don't pay again");
    expect(waiting.answer).not.toContain('went through');

    const paid = await order(true);
    const done = (
      await ask(paid.device, { query: 'was I charged?', orderId: paid.orderId })
    ).json<Match>();
    expect(done).toMatchObject({ paymentState: 'paid' });
    expect(done.answer).toMatch(/went through.*receipt LK-/);

    // Someone else's order is not looked at.
    const stranger = await h.device();
    const nosy = (
      await ask(stranger, { query: 'did this payment go through?', orderId: paid.orderId })
    ).json<Match>();
    expect(nosy.paymentState).toBeNull();
  });

  it('HP-15: the store sees how often an answer was used, whether it helped, and what went unmatched', async () => {
    const ho = await signedIn(ids.headOffice, 'store');
    const faq = (
      await h.post(
        '/v1/store/faqs',
        { question: `Is there parking ${tag}`, answer: 'Yes, at the back.', keywords: ['parking'] },
        ho,
      )
    ).json<{ id: string }>();
    const a = await h.device();
    const b = await h.device();
    const first = (await ask(a, { query: 'is there parking?' })).json<
      Match & { questionId: string }
    >();
    expect(first).toMatchObject({ matched: true, faqId: faq.id });
    const second = (await ask(b, { query: 'where is parking' })).json<
      Match & { questionId: string }
    >();
    const feedback = (device: string, id: string, helped: boolean) =>
      h.post(`/v1/help/questions/${id}/feedback`, { helped }, dev(device));
    expect((await feedback(a, first.questionId, true)).statusCode).toBe(204);
    // Only the asking phone, once: a second answer is ignored, another phone is not found.
    expect((await feedback(a, first.questionId, false)).statusCode).toBe(204);
    expect((await feedback(a, second.questionId, true)).statusCode).toBe(404);
    expect((await feedback(b, second.questionId, false)).statusCode).toBe(204);

    // Unmatched questions keep their words without the phone number; the same question once.
    const unmatched = `do you sell cooking gas ${tag}`;
    const asked = (
      await ask(a, { query: `Do you sell cooking gas ${tag}? call 0803 118 1180` })
    ).json<Match & { questionId: string }>();
    expect(asked.matched).toBe(false);
    expect((await feedback(a, asked.questionId, true)).statusCode).toBe(409);
    await ask(b, { query: `do you sell cooking GAS ${tag}? call 0803 118 1180` });
    const stored = await one<{ q: string }>(
      `SELECT question_scrubbed AS q FROM help_questions WHERE id = $1`,
      [asked.questionId],
    );
    expect(stored.q).not.toContain('0803');

    const listed = (await h.get('/v1/store/faqs', ho)).json<
      { id: string; askedCount?: number; helpedPct?: number | null }[]
    >();
    expect(listed.find((f) => f.id === faq.id)).toMatchObject({ askedCount: 2, helpedPct: 50 });

    const manager = await signedIn(ids.manager, 'store');
    const res = await h.get('/v1/store/faqs/unmatched', manager);
    expect(res.statusCode).toBe(200);
    const row = res
      .json<{ data: { question: string; count: number }[] }>()
      .data.find((q) => q.question.toLowerCase().startsWith(unmatched));
    expect(row).toMatchObject({ count: 2 });
    expect(row?.question).toContain('[number]');
    const other = await signedIn(ids.otherHeadOffice, 'store');
    const theirs = (await h.get('/v1/store/faqs/unmatched', other)).json<{
      data: { question: string }[];
    }>();
    expect(theirs.data.some((q) => q.question.includes(tag))).toBe(false);
    expect((await h.get('/v1/store/faqs/unmatched?from=7-12-2026', manager)).statusCode).toBe(400);

    // Testing from the dashboard answers the same way and records nothing.
    const before = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM help_questions WHERE organisation_id = $1`,
      [fx.org],
    );
    const tried = await h.post('/v1/store/faqs/match', { query: 'is there parking?' }, manager);
    expect(tried.statusCode).toBe(200);
    expect(tried.json<Match>()).toMatchObject({ matched: true, faqId: faq.id, questionId: null });
    const after = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM help_questions WHERE organisation_id = $1`,
      [fx.org],
    );
    expect(after.n).toBe(before.n);

    // Kept 30 days (lead, 7 Dec 2026).
    await h.sql.query(
      `UPDATE help_questions SET asked_at = asked_at - interval '31 days' WHERE id = $1`,
      [asked.questionId],
    );
    await h.modules.privacy.retentionPurge();
    const gone = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM help_questions WHERE id = $1`,
      [asked.questionId],
    );
    expect(gone.n).toBe(0);
  });

  it('suggests FAQs for the screen', async () => {
    const device = await h.device();
    const res = await h.get(`/v1/help/faqs?screen=store&branchId=${fx.branch}`, dev(device));
    expect(res.statusCode).toBe(200);
    expect(res.json<{ question: string }[]>().length).toBeGreaterThan(0);
  });
});

describe('tickets (HP-07–14, 9.3)', () => {
  it('ac-9.3: a message reaches the branch inbox within 10 s with the order details attached', async () => {
    const listener = new pg.Client({ connectionString: inject('db').platformUrl });
    await listener.connect();
    const events: { channel: string; type: string; data: { ticketId?: string } }[] = [];
    listener.on('notification', (n) => {
      if (n.payload !== undefined) events.push(JSON.parse(n.payload) as (typeof events)[number]);
    });
    await listener.query(`LISTEN ${NOTIFY_CHANNEL}`);
    try {
      const r = await order(true);
      const started = Date.now();
      const res = await createTicket(r.device, {
        orderId: r.orderId,
        message: 'I was charged but the app says pending',
        chatTranscript: [{ from: 'shopper', text: 'was I charged?' }],
        recentRequestIds: ['91c0-44ad'],
      });
      expect(res.statusCode).toBe(201);
      const ticket = res.json<Ticket>();
      expect(ticket.ticketNumber).toMatch(/^T-LK-\d{5}$/);
      expect(ticket.context).toBeUndefined(); // the snapshot is for the store
      while (
        events.filter((e) => e.data.ticketId === ticket.id).length < 2 &&
        Date.now() - started < 10_000
      )
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(
        events
          .filter((e) => e.data.ticketId === ticket.id)
          .map((e) => `${e.channel.split(':')[0] ?? ''} ${e.type}`)
          .sort(),
      ).toEqual(['branch ticket.updated', 'org ticket.updated']);
      expect(Date.now() - started).toBeLessThan(10_000);

      const manager = await signedIn(ids.manager, 'store');
      const inbox = await h.get('/v1/store/support/tickets?status=new', manager);
      expect(inbox.json<{ data: Ticket[] }>().data.map((t) => t.id)).toContain(ticket.id);
      const full = (await h.get(`/v1/store/support/tickets/${ticket.id}`, manager)).json<Ticket>();
      expect(full.context?.order).toMatchObject({
        status: 'paid',
        payments: [{ reference: r.reference }],
      });
      const raw = JSON.stringify(full.context);
      expect(raw).toContain('91c0-44ad');
    } finally {
      await listener.end();
    }
  });

  it('a store reply reaches the shopper’s Support tab and their email; notes stay internal', async () => {
    const device = await h.device();
    const email = `guest.${tag}.${randomBytes(2).toString('hex')}@example.com`;
    const ticket = (
      await createTicket(device, {
        category: 'exit',
        message: 'The gate did not open',
        guestEmail: email,
      })
    ).json<Ticket>();
    const manager = await signedIn(ids.manager, 'store');
    await h.post(
      `/v1/support/tickets/${ticket.id}/messages`,
      {
        body: 'Checker said the QR had expired',
        clientMessageId: randomUUID(),
        internalNote: true,
      },
      { ...manager, ...key() },
    );
    expect(await h.lastMessage(email)).toBeUndefined();
    const reply = await h.post(
      `/v1/support/tickets/${ticket.id}/messages`,
      { body: 'Sorry! Show this message at the exit desk.', clientMessageId: randomUUID() },
      { ...manager, ...key() },
    );
    expect(reply.statusCode).toBe(201);

    const mine = (await h.get('/v1/me/support/tickets', dev(device))).json<{ data: Ticket[] }>();
    expect(mine.data.find((t) => t.id === ticket.id)).toMatchObject({
      status: 'in_progress',
      unreadForShopper: true,
    });
    const thread = (await h.get(`/v1/support/tickets/${ticket.id}/messages`, dev(device))).json<
      Message[]
    >();
    expect(thread.map((m) => m.authorType)).toEqual(['shopper', 'store']);
    expect(thread.some((m) => m.body.includes('expired'))).toBe(false);
    const staffThread = (await h.get(`/v1/support/tickets/${ticket.id}/messages`, manager)).json<
      Message[]
    >();
    expect(staffThread.filter((m) => m.internalNote === true)).toHaveLength(1);
    expect((await h.lastMessage(email))?.text).toContain('Show this message at the exit desk');

    // A shopper cannot post internal notes, nor read another device's ticket.
    expect(
      (
        await h.post(
          `/v1/support/tickets/${ticket.id}/messages`,
          { body: 'note', clientMessageId: randomUUID(), internalNote: true },
          { ...dev(device), ...key() },
        )
      ).statusCode,
    ).toBe(400);
    const stranger = await h.device();
    expect(
      (await h.get(`/v1/support/tickets/${ticket.id}/messages`, dev(stranger))).statusCode,
    ).toBe(404);
  });

  it('resolve, rate, and a new shopper message reopens (HP-11, HP-14)', async () => {
    const device = await h.device();
    const ticket = (await createTicket(device, { category: 'app' })).json<Ticket>();
    const manager = await signedIn(ids.manager, 'store');
    const rateEarly = await h.post(
      `/v1/support/tickets/${ticket.id}/rating`,
      { score: 5 },
      dev(device),
    );
    expect(rateEarly.statusCode).toBe(409);
    const resolved = await h.app.inject({
      method: 'PATCH',
      url: `/v1/store/support/tickets/${ticket.id}`,
      headers: manager,
      payload: { status: 'resolved' },
    });
    expect(resolved.json<Ticket>().status).toBe('resolved');
    expect(
      (await h.post(`/v1/support/tickets/${ticket.id}/rating`, { score: 4 }, dev(device)))
        .statusCode,
    ).toBe(204);
    await h.post(
      `/v1/support/tickets/${ticket.id}/messages`,
      { body: 'It happened again', clientMessageId: randomUUID() },
      { ...dev(device), ...key() },
    );
    const again = (await h.get(`/v1/store/support/tickets/${ticket.id}`, manager)).json<Ticket>();
    expect(again).toMatchObject({ status: 'in_progress', rating: 4 });
  });

  it('the same ticket sent twice from the outbox makes one ticket', async () => {
    const device = await h.device();
    const clientRequestId = randomUUID();
    const a = await createTicket(device, { clientRequestId });
    const b = await createTicket(device, { clientRequestId });
    expect(b.json<Ticket>().id).toBe(a.json<Ticket>().id);
  });

  it('HP-12: no first reply in time → head office, once; HP-13: escalation to Skipa', async () => {
    const device = await h.device();
    const ticket = (await createTicket(device, { category: 'refund' })).json<Ticket>();
    expect(await h.modules.support.watchFirstReplies()).toBe(0);
    h.clock.advance(16 * 60_000); // the default first reply time is 15 minutes
    const before = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE related_id = $1 AND template_key = 'ticket_late'`,
      [ticket.id],
    );
    expect(before.n).toBe(0);
    await h.modules.support.watchFirstReplies();
    await h.modules.support.watchFirstReplies();
    const after = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE related_id = $1 AND template_key = 'ticket_late'`,
      [ticket.id],
    );
    expect(after.n).toBe(1);
    expect((await h.lastMessage(headOfficeEmail))?.subject).toMatch(/^No reply yet · T-LK-/);
    const manager = await signedIn(ids.manager, 'store');
    const late = await h.get('/v1/store/support/tickets?late=true', manager);
    expect(late.json<{ data: Ticket[] }>().data.map((t) => t.id)).toContain(ticket.id);

    // Gaps 17–18: the inbox row has the subject, the last message, the shopper and the timings.
    const row = late.json<{ data: Ticket[] }>().data.find((t) => t.id === ticket.id);
    expect(row).toMatchObject({
      subject: 'Help',
      lastMessagePreview: 'Help',
      firstRepliedAt: null,
      escalatedAt: null,
      shopperLabel: 'Guest',
    });
    expect(row?.escalatedToHeadOfficeAt).not.toBeNull();

    // Gap 19: what went wrong and a note go to Skipa with the escalation.
    const escalated = await h.post(
      `/v1/store/support/tickets/${ticket.id}/escalate`,
      { reason: 'Payment page froze', note: 'Paystack shows success' },
      manager,
    );
    expect(escalated.statusCode).toBe(200);
    expect(escalated.json<Ticket>().escalatedAt).toEqual(expect.stringMatching(/^2\d{3}-/));
    const internal = await one<{ body: string }>(
      `SELECT body FROM support_messages WHERE ticket_id = $1 AND author_type = 'system'
        ORDER BY created_at DESC LIMIT 1`,
      [ticket.id],
    );
    expect(internal.body).toContain('What went wrong: Payment page froze');
    expect(internal.body).toContain('Note for Skipa: Paystack shows success');
    // An empty body still works for older clients.
    expect(
      (await h.post(`/v1/store/support/tickets/${ticket.id}/escalate`, {}, manager)).statusCode,
    ).toBe(200);
    const admin = await signedIn(ids.superAdmin, 'admin');
    const all = await h.get('/v1/admin/support/tickets?escalated=true', admin);
    expect(all.json<{ data: Ticket[] }>().data.map((t) => t.id)).toContain(ticket.id);
    const alert = await one<{ code: string }>(`SELECT code FROM alerts WHERE dedupe_key = $1`, [
      `SUPP-002:${ticket.id}`,
    ]);
    expect(alert.code).toBe('SUPP-002');

    // Gap 98: the whole thread for the Skipa team, and the support figures.
    const detail = await h.get(`/v1/admin/support/tickets/${ticket.id}`, admin);
    expect(detail.statusCode).toBe(200);
    const thread = detail.json<{
      ticket: Ticket & { escalatedAt: string | null };
      messages: { body: string; internalNote?: boolean }[];
    }>();
    expect(thread.ticket.id).toBe(ticket.id);
    expect(thread.ticket.escalatedAt).not.toBeNull();
    expect(thread.messages.some((m) => m.body.includes('Note for Skipa'))).toBe(true);
    expect(
      (await h.get(`/v1/admin/support/tickets/00000000-0000-4000-8000-000000000000`, admin))
        .statusCode,
    ).toBe(404);
    expect((await h.get(`/v1/admin/support/tickets/${ticket.id}`, manager)).statusCode).toBe(403);
    const figures = await h.get('/v1/admin/support/summary', admin);
    expect(figures.statusCode).toBe(200);
    const f = figures.json<{ open: number; escalated: number; questions: number }>();
    expect(f.open).toBeGreaterThan(0);
    expect(f.escalated).toBeGreaterThan(0);
    expect(f.questions).toBeGreaterThan(0);

    // Needs action clears once the store acts: a reply closes "no reply yet" (an internal note
    // does not), and resolving the ticket closes the escalation to Skipa.
    const status = async (code: string) =>
      (
        await one<{ status: string }>(`SELECT status FROM alerts WHERE dedupe_key = $1`, [
          `${code}:${ticket.id}`,
        ])
      ).status;
    expect(await status('SUPP-004')).toBe('open');
    const send = (internalNote: boolean) =>
      h.post(
        `/v1/support/tickets/${ticket.id}/messages`,
        { body: 'Looking into it', clientMessageId: randomUUID(), internalNote },
        { ...manager, ...key() },
      );
    expect((await send(true)).statusCode).toBe(201);
    expect(await status('SUPP-004')).toBe('open');
    expect((await send(false)).statusCode).toBe(201);
    expect(await status('SUPP-004')).toBe('resolved');
    expect(await status('SUPP-002')).toBe('open');
    const live = await h.get('/v1/store/live', manager);
    expect(
      live.json<{ needsAction: { code: string; linkPath: string | null }[] }>().needsAction,
    ).not.toContainEqual(
      expect.objectContaining({ code: 'SUPP-004', linkPath: `/support/${ticket.id}` }),
    );
    await h.app.inject({
      method: 'PATCH',
      url: `/v1/store/support/tickets/${ticket.id}`,
      headers: manager,
      payload: { status: 'resolved' },
    });
    expect(await status('SUPP-002')).toBe('resolved');
  });

  it('resolving a late ticket without replying also clears "no reply yet"', async () => {
    const ticket = (await createTicket(await h.device(), { category: 'refund' })).json<Ticket>();
    h.clock.advance(16 * 60_000);
    await h.modules.support.watchFirstReplies();
    const manager = await signedIn(ids.manager, 'store');
    await h.app.inject({
      method: 'PATCH',
      url: `/v1/store/support/tickets/${ticket.id}`,
      headers: manager,
      payload: { status: 'resolved' },
    });
    const alert = await one<{ status: string }>(`SELECT status FROM alerts WHERE dedupe_key = $1`, [
      `SUPP-004:${ticket.id}`,
    ]);
    expect(alert.status).toBe('resolved');
  });
});

describe('platform FAQs for the super admin (gap 98)', () => {
  it('have a topic and how they were used at every store', async () => {
    const admin = await signedIn(ids.superAdmin, 'admin');
    const created = await h.post(
      '/v1/admin/faqs',
      {
        question: `How do refunds work ${tag}`,
        answer: 'Ask the store; it pays you back.',
        topic: 'refund',
      },
      admin,
    );
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ topic: 'refund' });
    const bad = await h.post(
      '/v1/admin/faqs',
      { question: 'What now', answer: 'Something', topic: 'weather' },
      admin,
    );
    expect(bad.statusCode).toBe(400);
    const listed = (await h.get('/v1/admin/faqs', admin))
      .json<{ id: string; topic: string | null; askedCount: number; notHelpedCount: number }[]>()
      .find((x) => x.id === created.json<{ id: string }>().id);
    expect(listed).toMatchObject({ topic: 'refund', askedCount: 0, notHelpedCount: 0 });
  });
});
