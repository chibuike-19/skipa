// Payment confirmation (PRD 8.5 AC, PY-02–04, IR-01, IR-02, SH-17–19): webhook signatures and
// de-duplication, verify rules, late success, stray charges, the sweep, the phone's nudge and the
// redirect return; and what Paid produces (receipt, exit plan, POS sale, session ended).
import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, inject, it } from 'vitest';

import pg from 'pg';

import { PGBOSS_SCHEMA } from '../../../src/platform/queue.ts';
import { NOTIFY_CHANNEL } from '../../../src/platform/realtime.ts';
import { identityHarness, staffFixture, type IdentityHarness } from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
const tag = randomBytes(3).toString('hex');
let qrCode = '';
const prod = { malt: '', tv: '' };

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

async function product(name: string, categoryId: string, priceKobo: number) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id, weight_grams)
     VALUES ($1, $2, $3, $4, $5, 400) RETURNING id`,
    [
      fx.org,
      `POS-${randomInt(0, 1e9)}`,
      `615${String(randomInt(0, 1_000_000_000)).padStart(10, '0')}`,
      name,
      categoryId,
    ],
  );
  await h.sql.query(
    `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty,
       price_synced_at)
     VALUES ($1, $2, $3, $4, 10, now())`,
    [fx.branch, id, fx.org, priceKobo],
  );
  return id;
}

const dev = (device: string) => ({ 'x-skipa-device': device });

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  receiptId: string | null;
  paidAt: string | null;
  exitValidUntil: string | null;
}

/** A checked-in device with an order and a started card payment. */
async function pendingOrder(lines = [{ productId: prod.malt, quantity: 2, price: 40_000 }]) {
  // Tests move the clock forward; keep prices fresh by that clock (24-hour stale rule).
  await h.sql.query(`UPDATE branch_products SET price_synced_at = $2 WHERE branch_id = $1`, [
    fx.branch,
    h.clock.now(),
  ]);
  const device = await h.device();
  const checkIn = await h.post('/v1/check-ins', { qrCode }, dev(device));
  const sessionId = checkIn.json<{ sessionId: string }>().sessionId;
  const created = await h.post(
    '/v1/orders',
    {
      sessionId,
      channel: 'card',
      items: lines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        expectedUnitPriceKobo: l.price,
      })),
    },
    { ...dev(device), 'idempotency-key': randomUUID() },
  );
  expect(created.statusCode).toBe(201);
  const order = created.json<Order>();
  const attempt = await startAttempt(device, order.id);
  return { device, sessionId, order, ...attempt };
}

async function startAttempt(device: string, orderId: string, channel = 'card') {
  const res = await h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel },
    { ...dev(device), 'idempotency-key': randomUUID() },
  );
  expect(res.statusCode).toBe(201);
  const { attemptId, reference } = res.json<{ attemptId: string; reference: string }>();
  return { attemptId, reference };
}

function webhook(body: object, secret = h.paystack.webhookSecret) {
  const raw = JSON.stringify(body);
  return h.app.inject({
    method: 'POST',
    url: '/v1/webhooks/paystack',
    headers: {
      'content-type': 'application/json',
      'x-paystack-signature': createHmac('sha512', secret).update(raw).digest('hex'),
    },
    payload: raw,
  });
}

function chargeSuccess(reference: string, amount: number) {
  const t = h.paystack.transactions.get(reference);
  return {
    event: 'charge.success',
    data: {
      id: t?.id ?? 1,
      status: 'success',
      reference,
      amount,
      currency: 'NGN',
      customer: { id: 9, email: 'o-x@pay.skipa.test', first_name: 'A' },
      authorization: { bin: '408408', last4: '4081', authorization_code: 'AUTH_secret' },
    },
  };
}

async function processEventsFor(reference: string) {
  const { rows } = await h.sql.query<{ id: string }>(
    `SELECT id FROM paystack_events WHERE reference = $1 AND processed_at IS NULL`,
    [reference],
  );
  for (const r of rows) await h.modules.payments.processWebhook(r.id);
}

const getOrder = async (device: string, id: string) =>
  (await h.get(`/v1/orders/${id}`, dev(device))).json<Order>();

const count = async (sql: string, params: unknown[]) =>
  (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).n;

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `confirm-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}CF-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
     VALUES ($1, $2, $3, 'Main entrance')`,
    [fx.org, fx.branch, qrCode],
  );
  const { id: cat } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Drinks ${tag}`],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
     VALUES ($1, $2, $3, true)`,
    [fx.branch, cat, fx.org],
  );
  prod.malt = await product('Malt drink 33 cl', cat, 40_000);
  prod.tv = await product('Television', cat, 3_000_000);
});

describe('webhook (PY-04, NF-09)', () => {
  it('a signed charge.success, once verified, makes the order Paid with everything Paid brings', async () => {
    const { device, sessionId, order, reference, attemptId } = await pendingOrder();
    h.paystack.settle(reference, 'success');
    const res = await webhook(chargeSuccess(reference, 80_000));
    expect(res.statusCode).toBe(200);
    await processEventsFor(reference);

    const paid = await getOrder(device, order.id);
    expect(paid.status).toBe('paid');
    expect(paid.receiptId).not.toBeNull();
    expect(paid.paidAt).not.toBeNull();
    const window = Date.parse(paid.exitValidUntil ?? '') - h.clock.now().getTime();
    expect(window).toBeGreaterThan(29 * 60_000);
    expect(window).toBeLessThanOrEqual(30 * 60_000);

    const receipt = await one<{
      receipt_number: string;
      dispute_evidence: Record<string, unknown>;
    }>(`SELECT receipt_number, dispute_evidence FROM receipts WHERE order_id = $1`, [order.id]);
    expect(receipt.receipt_number).toMatch(/^LK-\d{5}$/);
    expect(receipt.dispute_evidence).toMatchObject({
      reference,
      amountKobo: 80_000,
      cardBin: '408408',
      cardLast4: '4081',
      items: [{ name: 'Malt drink 33 cl', quantity: 2 }],
    });
    const attempt = await one<{ status: string; verified_via: string; card_last4: string }>(
      `SELECT status, verified_via, card_last4 FROM payment_attempts WHERE id = $1`,
      [attemptId],
    );
    expect(attempt).toEqual({ status: 'success', verified_via: 'webhook', card_last4: '4081' });
    const plan = await one<{ flagged: boolean; expected_weight_grams: number }>(
      `SELECT flagged, expected_weight_grams FROM exit_plans WHERE order_id = $1`,
      [order.id],
    );
    expect(plan.expected_weight_grams).toBe(800);
    const posting = await one<{ kind: string; status: string; payload: Record<string, unknown> }>(
      `SELECT kind, status, payload FROM pos_postings WHERE idempotency_key = $1`,
      [`sale:${order.id}`],
    );
    expect(posting).toMatchObject({
      kind: 'sale',
      status: 'pending',
      payload: {
        receiptNumber: receipt.receipt_number,
        branchCode: 'LK',
        totalKobo: 80_000,
        tenders: [{ channel: 'card', amountKobo: 80_000, reference }],
        lines: [expect.objectContaining({ quantity: 2 })],
      },
    });
    const line = (posting.payload.lines as { posProductId: string }[])[0];
    expect(line?.posProductId).toMatch(/^POS-/);
    const session = await one<{ status: string; end_reason: string }>(
      `SELECT status, end_reason FROM shopping_sessions WHERE id = $1`,
      [sessionId],
    );
    expect(session).toEqual({ status: 'paid', end_reason: 'paid' });
    const history = await h.sql.query<{ to_status: string; actor_type: string }>(
      `SELECT to_status, actor_type FROM order_status_history WHERE order_id = $1
        ORDER BY created_at, id`,
      [order.id],
    );
    expect(history.rows.map((r) => r.to_status)).toEqual(['created', 'pending', 'paid']);
    expect(history.rows.at(-1)?.actor_type).toBe('paystack');

    // The stored webhook keeps no customer email or authorisation code.
    const stored = await one<{ payload: object }>(
      `SELECT payload FROM paystack_events WHERE reference = $1`,
      [reference],
    );
    expect(JSON.stringify(stored.payload)).not.toMatch(/o-x@pay|AUTH_secret|first_name/);
  });

  it('publishes order.updated and receipt.issued to the order and branch channels on commit', async () => {
    const listener = new pg.Client({ connectionString: inject('db').platformUrl });
    await listener.connect();
    const events: { channel: string; type: string; data: Record<string, unknown> }[] = [];
    listener.on('notification', (n) => {
      if (n.payload !== undefined) events.push(JSON.parse(n.payload) as (typeof events)[number]);
    });
    await listener.query(`LISTEN ${NOTIFY_CHANNEL}`);
    try {
      const { order, reference, attemptId } = await pendingOrder();
      h.paystack.settle(reference, 'success');
      const started = Date.now();
      await h.modules.payments.confirmations.verifyAttempt(attemptId);
      while (
        events.filter((e) => e.data.orderId === order.id).length < 3 &&
        Date.now() - started < 5_000
      )
        await new Promise((r) => setTimeout(r, 20));
      const mine = events.filter((e) => e.data.orderId === order.id);
      expect(mine.map((e) => `${e.channel.split(':')[0] ?? ''} ${e.type}`).sort()).toEqual([
        'branch receipt.issued',
        'order order.updated',
        'order receipt.issued',
      ]);
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      await listener.end();
    }
  });

  it('the same webhook 10 times makes one Paid order and one receipt (8.5 AC)', async () => {
    const { device, order, reference } = await pendingOrder();
    h.paystack.settle(reference, 'success');
    for (let i = 0; i < 10; i++)
      expect((await webhook(chargeSuccess(reference, 80_000))).statusCode).toBe(200);
    expect(await count('paystack_events WHERE reference = $1', [reference])).toBe(1);
    await processEventsFor(reference);
    await h.modules.payments.confirmations.verifyReference(reference, 'poll');
    expect((await getOrder(device, order.id)).status).toBe('paid');
    expect(await count('receipts WHERE order_id = $1', [order.id])).toBe(1);
    expect(await count('pos_postings WHERE source_id = $1', [order.id])).toBe(1);
    expect(
      await count(`order_status_history WHERE order_id = $1 AND to_status = 'paid'`, [order.id]),
    ).toBe(1);
  });

  it('a bad signature gets 401 and changes nothing (PAY-009)', async () => {
    const { device, order, reference } = await pendingOrder();
    h.paystack.settle(reference, 'success');
    const res = await webhook(chargeSuccess(reference, 80_000), 'not-the-secret');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'PAY-009' } });
    expect(await count('paystack_events WHERE reference = $1', [reference])).toBe(0);
    expect((await getOrder(device, order.id)).status).toBe('pending');
  });

  it('a webhook is never trusted on its own: no receipt until Paystack verify agrees (8.5 AC)', async () => {
    const { device, order, reference } = await pendingOrder();
    // Paystack's verify still says the charge is ongoing.
    await webhook(chargeSuccess(reference, 80_000));
    await processEventsFor(reference);
    expect((await getOrder(device, order.id)).status).toBe('pending');
    expect(await count('receipts WHERE order_id = $1', [order.id])).toBe(0);
  });
});

describe('verify rules (PY-02)', () => {
  it('an amount mismatch gives no receipt, a stray charge and a PAY-010 alert (8.5 AC)', async () => {
    const { device, order, reference, attemptId } = await pendingOrder();
    h.paystack.settle(reference, 'success', { amountKobo: 70_000 });
    expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('mismatch');
    expect(await count('receipts WHERE order_id = $1', [order.id])).toBe(0);
    expect((await getOrder(device, order.id)).status).toBe('failed');
    const stray = await one<{ cause: string; amount_kobo: string }>(
      `SELECT cause, amount_kobo FROM stray_charges WHERE reference = $1`,
      [reference],
    );
    expect(stray).toEqual({ cause: 'amount_mismatch', amount_kobo: '70000' });
    const alert = await one<{ severity: string; code: string }>(
      `SELECT severity, code FROM alerts WHERE dedupe_key = $1`,
      [`PAY-010:${reference}`],
    );
    expect(alert).toEqual({ severity: 'critical', code: 'PAY-010' });
  });

  it('another subaccount or currency is a mismatch too', async () => {
    const a = await pendingOrder();
    h.paystack.settle(a.reference, 'success', { subaccountCode: 'ACCT_someone_else' });
    expect(await h.modules.payments.confirmations.verifyAttempt(a.attemptId)).toBe('mismatch');
    const b = await pendingOrder();
    h.paystack.settle(b.reference, 'success', { currency: 'USD' });
    expect(await h.modules.payments.confirmations.verifyAttempt(b.attemptId)).toBe('mismatch');
  });

  it('a failed charge fails the order; the shopper can pay again on the same order', async () => {
    const { device, sessionId, order, reference, attemptId } = await pendingOrder();
    h.paystack.settle(reference, 'failed');
    expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('failed');
    expect((await getOrder(device, order.id)).status).toBe('failed');
    const session = await one<{ status: string }>(
      `SELECT status FROM shopping_sessions WHERE id = $1`,
      [sessionId],
    );
    expect(session.status).toBe('active');

    const retry = await startAttempt(device, order.id);
    h.paystack.settle(retry.reference, 'success');
    expect(await h.modules.payments.confirmations.verifyAttempt(retry.attemptId)).toBe('paid');
    expect((await getOrder(device, order.id)).status).toBe('paid');
  });

  it('"abandoned" while the Paystack page may still be open is not final', async () => {
    const { device, order, reference, attemptId } = await pendingOrder();
    h.paystack.settle(reference, 'abandoned');
    expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('pending');
    h.clock.advance(31 * 60_000);
    expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('abandoned');
    expect((await getOrder(device, order.id)).status).toBe('failed');
  });

  it('a payment confirmed 15 minutes late still gets a receipt and a POS sale (8.5 AC, IR-01)', async () => {
    const { device, order, reference, attemptId } = await pendingOrder();
    h.paystack.settle(reference, 'failed');
    await h.modules.payments.confirmations.verifyAttempt(attemptId);
    expect((await getOrder(device, order.id)).status).toBe('failed');

    h.clock.advance(15 * 60_000);
    h.paystack.settle(reference, 'success'); // the bank's late answer
    expect(
      await h.modules.payments.confirmations.verifyReference(reference, 'reconciliation'),
    ).toBe('paid');
    const paid = await getOrder(device, order.id);
    expect(paid.status).toBe('paid');
    expect(await count('pos_postings WHERE source_id = $1', [order.id])).toBe(1);
    // The exit window starts when the receipt is issued.
    expect(Date.parse(paid.exitValidUntil ?? '')).toBeGreaterThan(
      h.clock.now().getTime() + 29 * 60_000,
    );
  });

  it('a superseded attempt paid after the order was paid is a stray charge, not a second receipt (IR-02)', async () => {
    const { device, order, reference: first } = await pendingOrder();
    const second = await startAttempt(device, order.id, 'bank_transfer');
    h.paystack.settle(second.reference, 'success');
    expect(await h.modules.payments.confirmations.verifyAttempt(second.attemptId)).toBe('paid');

    h.paystack.settle(first, 'success');
    expect(await h.modules.payments.confirmations.verifyReference(first, 'webhook')).toBe('stray');
    expect(await count('receipts WHERE order_id = $1', [order.id])).toBe(1);
    const stray = await one<{ cause: string }>(
      `SELECT cause FROM stray_charges WHERE reference = $1`,
      [first],
    );
    expect(stray.cause).toBe('superseded_attempt');
    expect(
      await count(`alerts WHERE dedupe_key = $1 AND code = 'PAY-011'`, [`PAY-011:${first}`]),
    ).toBe(1);
    // Seen again: still one stray charge and one alert.
    expect(await h.modules.payments.confirmations.verifyReference(first, 'poll')).toBe('stray');
    expect(await count('stray_charges WHERE reference = $1', [first])).toBe(1);
  });
});

describe('polling, sweep, nudge and return (PY-03, SH-19, Q09)', () => {
  it('starting a payment schedules verifies at +10 s, +30 s, +2 min and +10 min', async () => {
    const { attemptId } = await pendingOrder();
    const { rows } = await h.sql.query<{ singleton_key: string }>(
      `SELECT singleton_key FROM ${PGBOSS_SCHEMA}.job
        WHERE name = 'payments.verify' AND data->>'attemptId' = $1 ORDER BY start_after`,
      [attemptId],
    );
    expect(rows.map((r) => r.singleton_key)).toEqual(
      ['10', '30', '120', '600'].map((s) => `${attemptId}:${s}`),
    );
  });

  it('the sweep re-verifies older attempts and expires them after 24 hours', async () => {
    const { device, order, attemptId } = await pendingOrder();
    h.clock.advance(11 * 60_000);
    await h.modules.payments.confirmations.sweep();
    expect(
      await count(`${PGBOSS_SCHEMA}.job WHERE name = 'payments.verify' AND singleton_key = $1`, [
        `${attemptId}:sweep`,
      ]),
    ).toBe(1);

    h.clock.advance(24 * 3_600_000);
    await h.modules.payments.confirmations.sweep();
    const row = await one<{ status: string }>(`SELECT status FROM payment_attempts WHERE id = $1`, [
      attemptId,
    ]);
    expect(row.status).toBe('abandoned');
    expect((await getOrder(device, order.id)).status).toBe('failed');
  });

  it('the nudge verifies now, is limited to once per 5 seconds, and never pays by itself', async () => {
    const { device, order, reference } = await pendingOrder();
    const early = await h.post(`/v1/orders/${order.id}/verify`, {}, dev(device));
    expect(early.statusCode).toBe(202);
    expect(early.json<Order>().status).toBe('pending');
    const tooSoon = await h.post(`/v1/orders/${order.id}/verify`, {}, dev(device));
    expect(tooSoon.statusCode).toBe(429);

    await new Promise((r) => setTimeout(r, 5_100));
    h.paystack.settle(reference, 'success');
    const later = await h.post(`/v1/orders/${order.id}/verify`, {}, dev(device));
    expect(later.statusCode).toBe(202);
    expect(later.json<Order>()).toMatchObject({ status: 'paid' });
    expect(later.json<Order>().receiptId).not.toBeNull();
  }, 15_000);

  it('the redirect return queues a verify and sends the shopper to the confirming screen', async () => {
    const { order, reference, attemptId } = await pendingOrder();
    const res = await h.get(`/v1/payments/return?reference=${encodeURIComponent(reference)}`);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`https://shop.skipa.test/orders/${order.id}/confirming`);
    expect(
      await count(`${PGBOSS_SCHEMA}.job WHERE name = 'payments.verify' AND singleton_key = $1`, [
        `${attemptId}:return`,
      ]),
    ).toBe(1);

    const unknown = await h.get('/v1/payments/return?trxref=SKP-XX-00001-A1-000000');
    expect(unknown.headers.location).toBe('https://shop.skipa.test/');
    expect((await h.get('/v1/payments/return')).statusCode).toBe(400);
  });
});

describe('exit plan at Paid (EX-07)', () => {
  it('flags an item over the price threshold and records the random-check block', async () => {
    const { order, reference, attemptId } = await pendingOrder([
      { productId: prod.tv, quantity: 1, price: 3_000_000 },
    ]);
    h.paystack.settle(reference, 'success', { amountKobo: 3_000_000 });
    expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('paid');
    const plan = await one<{
      flagged: boolean;
      reasons: { rule: string }[];
      random_rate_pct: number;
    }>(`SELECT flagged, reasons, random_rate_pct FROM exit_plans WHERE order_id = $1`, [order.id]);
    expect(plan.flagged).toBe(true);
    expect(plan.reasons.map((r) => r.rule)).toEqual(['price_threshold']);
    expect(plan.random_rate_pct).toBe(5);
    const block = await one<{ block_size: number; next_position: number }>(
      `SELECT block_size, next_position FROM random_check_blocks WHERE branch_id = $1`,
      [fx.branch],
    );
    expect(block.block_size).toBe(40);
    expect(block.next_position).toBeGreaterThan(0);
  });
});
