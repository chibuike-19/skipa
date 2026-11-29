// Orders and payment attempts (PY-01, PY-11, PY-12, SH-16, SH-17, SH-19, CS-01, CS-03, CART-004,
// CART-006): prices re-checked, limits, idempotency, attempt re-use and the Paystack split.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { identityHarness, staffFixture, type IdentityHarness } from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
const tag = randomBytes(3).toString('hex');
let qrCode = '';
const prod = { malt: '', rice: '', till: '', heavy: '' };

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

async function product(name: string, categoryId: string, priceKobo: number, till = false) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id, weight_grams,
       sold_through_skipa)
     VALUES ($1, $2, $3, $4, $5, 400, $6) RETURNING id`,
    [
      fx.org,
      `P-${randomUUID()}`,
      `615${String(randomInt(0, 1_000_000_000)).padStart(10, '0')}`,
      name,
      categoryId,
      !till,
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
const key = () => ({ 'idempotency-key': randomUUID() });

async function session(device?: string) {
  const d = device ?? (await h.device());
  const res = await h.post('/v1/check-ins', { qrCode }, dev(d));
  expect(res.statusCode).toBe(201);
  return { device: d, sessionId: res.json<{ sessionId: string }>().sessionId };
}

type Line = { productId: string; quantity: number; expectedUnitPriceKobo?: number };
const malt = (quantity = 2): Line => ({
  productId: prod.malt,
  quantity,
  expectedUnitPriceKobo: 40_000,
});

function createOrder(
  s: { device: string; sessionId: string },
  items: Line[],
  headers: Record<string, string> = key(),
  channel = 'card',
) {
  return h.post(
    '/v1/orders',
    { sessionId: s.sessionId, items, channel },
    { ...dev(s.device), ...headers },
  );
}

interface Order {
  id: string;
  orderNumber: string;
  status: string;
  totalKobo: number;
  itemCount: number;
  items: { name: string; quantity: number; unitPriceKobo: number; categoryName: string }[];
  pendingSince: string | null;
  pendingTooLong: boolean;
}
interface Attempt {
  attemptId: string;
  reference: string;
  accessCode: string;
  authorizationUrl: string;
  publicKey: string;
  amountKobo: number;
}

async function newOrder(items: Line[] = [malt()]) {
  const s = await session();
  const res = await createOrder(s, items);
  expect(res.statusCode).toBe(201);
  return { ...s, order: res.json<Order>() };
}

function pay(device: string, orderId: string, channel = 'card', headers = key()) {
  return h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel },
    { ...dev(device), ...headers },
  );
}

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `pay-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}AB-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
     VALUES ($1, $2, $3, 'Main entrance')`,
    [fx.org, fx.branch, qrCode],
  );
  const { id: drinks } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Drinks ${tag}`],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
     VALUES ($1, $2, $3, true)`,
    [fx.branch, drinks, fx.org],
  );
  prod.malt = await product('Malt drink 33 cl', drinks, 40_000);
  prod.rice = await product('Rice 5 kg', drinks, 1_250_000);
  prod.till = await product('Gin 75 cl', drinks, 900_000, true);
  prod.heavy = await product('Generator', drinks, 9_000_000);
});

describe('creating an order (PY-01, CS-01)', () => {
  it('re-prices the cart, keeps a snapshot of each line and numbers the order per branch', async () => {
    const { order } = await newOrder([
      malt(2),
      { productId: prod.rice, quantity: 1, expectedUnitPriceKobo: 1_250_000 },
      malt(1), // same product on another line: counted once
    ]);
    expect(order).toMatchObject({
      status: 'created',
      itemCount: 4,
      totalKobo: 3 * 40_000 + 1_250_000,
      pendingSince: null,
      pendingTooLong: false,
    });
    expect(order.orderNumber).toMatch(/^SKP-LK-\d{5}$/);
    expect(order.items).toHaveLength(2);
    expect(order.items.find((i) => i.name === 'Malt drink 33 cl')).toMatchObject({
      quantity: 3,
      unitPriceKobo: 40_000,
      categoryName: `Drinks ${tag}`,
    });

    const row = await one<{ platform_fee_kobo: string; platform_fee_bps: number }>(
      `SELECT platform_fee_kobo, platform_fee_bps FROM orders WHERE id = $1`,
      [order.id],
    );
    // Pilot plan: no Skipa fee (CS-07).
    expect(row).toEqual({ platform_fee_kobo: '0', platform_fee_bps: 0 });
    const history = await h.sql.query<{
      from_status: string | null;
      to_status: string;
      request_id: string | null;
    }>(`SELECT from_status, to_status, request_id FROM order_status_history WHERE order_id = $1`, [
      order.id,
    ]);
    expect(history.rows).toHaveLength(1);
    expect(history.rows[0]).toMatchObject({ from_status: null, to_status: 'created' });
    expect(history.rows[0]?.request_id).not.toBeNull();
  });

  it('gives consecutive numbers to consecutive orders at a branch', async () => {
    const a = (await newOrder()).order.orderNumber;
    const b = (await newOrder()).order.orderNumber;
    expect(Number(b.slice(-5))).toBe(Number(a.slice(-5)) + 1);
  });

  it('returns the same order for the same Idempotency-Key, a new one for a new key (CS-03)', async () => {
    const s = await session();
    const headers = key();
    const first = await createOrder(s, [malt()], headers);
    const again = await createOrder(s, [malt()], headers);
    expect(again.statusCode).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.json<Order>().id).toBe(first.json<Order>().id);

    // Past the HTTP replay store (e.g. after it expired), the database still refuses a second
    // order for the same device and key.
    const viaService = await h.modules.payments.createOrder(
      { deviceId: h.modules.auth.devices.verify(s.device) },
      headers['idempotency-key'],
      { sessionId: s.sessionId, items: [malt()], channel: 'card' },
    );
    expect(viaService.id).toBe(first.json<Order>().id);

    const other = await createOrder(s, [malt()]);
    expect(other.json<Order>().id).not.toBe(first.json<Order>().id);
  });

  it('refuses a cart whose prices moved, and says which (SH-16, CART-006)', async () => {
    const s = await session();
    const res = await createOrder(s, [{ ...malt(), expectedUnitPriceKobo: 35_000 }]);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      error: {
        code: 'CART-006',
        details: {
          priceChanges: [{ productId: prod.malt, oldPriceKobo: 35_000, newPriceKobo: 40_000 }],
          blocked: [],
        },
      },
    });
    const { n } = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE session_id = $1`,
      [s.sessionId],
    );
    expect(n).toBe(0);
  });

  it('refuses items that cannot be sold through Skipa, and unknown products (CART-006)', async () => {
    const s = await session();
    const res = await createOrder(s, [
      malt(),
      { productId: prod.till, quantity: 1, expectedUnitPriceKobo: 900_000 },
      { productId: randomUUID(), quantity: 1, expectedUnitPriceKobo: 100 },
    ]);
    expect(res.statusCode).toBe(409);
    const { details } = res.json<{ error: { details: { blocked: object[] } } }>().error;
    expect(details.blocked).toEqual(
      expect.arrayContaining([
        { productId: prod.till, reason: 'till_only' },
        expect.objectContaining({ reason: 'not_ready' }),
      ]),
    );
  });

  it('enforces the branch limits (CART-004)', async () => {
    const s = await session();
    const res = await createOrder(s, [
      { productId: prod.heavy, quantity: 2, expectedUnitPriceKobo: 9_000_000 },
    ]);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({
      error: { code: 'CART-004', details: { limit: 'value', maxValueKobo: 15_000_000 } },
    });
  });

  it('needs the price the shopper saw on every line', async () => {
    const s = await session();
    const res = await createOrder(s, [{ productId: prod.malt, quantity: 1 }]);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      error: { code: 'SYS-400', details: { field: 'expectedUnitPriceKobo' } },
    });
  });

  it('refuses a payment method the branch switched off (PY-11, PAY-003)', async () => {
    await h.sql.query(
      `UPDATE branch_settings SET channel_ussd_enabled = false WHERE branch_id = $1`,
      [fx.branch],
    );
    try {
      const s = await session();
      const res = await createOrder(s, [malt()], key(), 'ussd');
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ error: { code: 'PAY-003' } });
    } finally {
      await h.sql.query(
        `UPDATE branch_settings SET channel_ussd_enabled = true WHERE branch_id = $1`,
        [fx.branch],
      );
    }
  });

  it('does not let another device order from a session or read the order', async () => {
    const { order } = await newOrder();
    const s = await session();
    const intruder = await h.device();
    const res = await createOrder({ device: intruder, sessionId: s.sessionId }, [malt()]);
    expect(res.statusCode).toBe(404);
    const read = await h.get(`/v1/orders/${order.id}`, dev(intruder));
    expect(read.statusCode).toBe(404);
  });

  it('ends the session when Skipa was switched off before paying (CART-002)', async () => {
    const s = await session();
    await h.sql.query(`UPDATE branches SET skipa_enabled = false WHERE id = $1`, [fx.branch]);
    try {
      const res = await createOrder(s, [malt()]);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ error: { code: 'CART-002' } });
    } finally {
      await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
    }
  });
});

describe('starting a payment (SH-17, PY-01, PY-12)', () => {
  it("initialises on the store's subaccount with Skipa's fee and the store bearing Paystack's", async () => {
    await h.sql.query(
      `UPDATE organisations SET plan = 'paid', platform_fee_bps = 200 WHERE id = $1`,
      [fx.org],
    );
    let started;
    try {
      started = await newOrder([malt(3)]); // ₦1,200 → 2% = ₦24
    } finally {
      await h.sql.query(
        `UPDATE organisations SET plan = 'pilot', platform_fee_bps = 0 WHERE id = $1`,
        [fx.org],
      );
    }
    const { device, sessionId, order } = started;
    const res = await pay(device, order.id);
    expect(res.statusCode).toBe(201);
    const attempt = res.json<Attempt>();
    expect(attempt).toMatchObject({
      amountKobo: 120_000,
      publicKey: h.paystack.publicKey,
      authorizationUrl: `https://checkout.paystack.com/${attempt.accessCode}`,
    });
    expect(attempt.reference).toMatch(new RegExp(`^${order.orderNumber}-A1-[0-9A-F]{6}$`));

    const sent = h.paystack.transactions.get(attempt.reference)?.request;
    expect(sent).toMatchObject({
      email: `o-${order.id}@pay.skipa.test`,
      amountKobo: 120_000,
      subaccount: `ACCT_${tag}`,
      transactionChargeKobo: 2_400,
      channels: ['card'],
      callbackUrl: 'https://api.skipa.test/v1/payments/return',
    });
    expect(sent?.metadata).toMatchObject({ order_id: order.id, attempt_id: attempt.attemptId });

    const read = await h.get(`/v1/orders/${order.id}`, dev(device));
    expect(read.json<Order>()).toMatchObject({ status: 'pending', pendingTooLong: false });
    expect(read.json<Order>().pendingSince).not.toBeNull();
    const row = await one<{ status: string; transaction_charge_kobo: string }>(
      `SELECT status, transaction_charge_kobo FROM payment_attempts WHERE id = $1`,
      [attempt.attemptId],
    );
    expect(row).toEqual({ status: 'pending', transaction_charge_kobo: '2400' });
    const sessionRow = await one<{ status: string }>(
      `SELECT status FROM shopping_sessions WHERE id = $1`,
      [sessionId],
    );
    expect(sessionRow.status).toBe('checkout');
    const history = await h.sql.query<{ to_status: string }>(
      `SELECT to_status FROM order_status_history WHERE order_id = $1 ORDER BY created_at, id`,
      [order.id],
    );
    expect(history.rows.map((r) => r.to_status)).toEqual(['created', 'pending']);
  });

  it('a double tap opens one charge: both taps get the same attempt', async () => {
    const { device, order } = await newOrder();
    const calls = h.paystack.initializeCalls.length;
    const first = await pay(device, order.id);
    const second = await pay(device, order.id);
    expect(second.statusCode).toBe(201);
    expect(second.json<Attempt>().attemptId).toBe(first.json<Attempt>().attemptId);
    expect(second.json<Attempt>().accessCode).toBe(first.json<Attempt>().accessCode);
    expect(h.paystack.initializeCalls.length).toBe(calls + 1);

    const replay = await pay(device, order.id, 'card', { 'idempotency-key': randomUUID() });
    expect(replay.json<Attempt>().attemptId).toBe(first.json<Attempt>().attemptId);
  });

  it('two taps at the same moment still make one attempt and one Paystack call', async () => {
    const { device, order } = await newOrder();
    const calls = h.paystack.initializeCalls.length;
    const taps = await Promise.all([pay(device, order.id), pay(device, order.id)]);
    const created = taps.filter((t) => t.statusCode === 201);
    expect(created.length).toBeGreaterThanOrEqual(1);
    // The loser either got the same attempt back or was told one is being started (SYS-410).
    for (const t of taps)
      if (t.statusCode !== 201) expect(t.json()).toMatchObject({ error: { code: 'SYS-410' } });
    expect(new Set(created.map((t) => t.json<Attempt>().attemptId)).size).toBe(1);
    expect(h.paystack.initializeCalls.length).toBe(calls + 1);
    const { n } = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM payment_attempts WHERE order_id = $1`,
      [order.id],
    );
    expect(n).toBe(1);
  });

  it('switching method supersedes the open attempt', async () => {
    const { device, order } = await newOrder();
    const card = (await pay(device, order.id, 'card')).json<Attempt>();
    const transfer = (await pay(device, order.id, 'bank_transfer')).json<Attempt>();
    expect(transfer.attemptId).not.toBe(card.attemptId);
    expect(transfer.reference).toMatch(new RegExp(`^${order.orderNumber}-A2-`));
    const rows = await h.sql.query<{ id: string; status: string }>(
      `SELECT id, status FROM payment_attempts WHERE order_id = $1`,
      [order.id],
    );
    expect(Object.fromEntries(rows.rows.map((r) => [r.id, r.status]))).toEqual({
      [card.attemptId]: 'superseded',
      [transfer.attemptId]: 'pending',
    });
  });

  it('starts a new attempt once the open one is 30 minutes old, and flags a long wait (SH-19)', async () => {
    const { device, order } = await newOrder();
    const first = (await pay(device, order.id)).json<Attempt>();
    h.clock.advance(2 * 60_000 + 1_000);
    const waiting = await h.get(`/v1/orders/${order.id}`, dev(device));
    expect(waiting.json<Order>().pendingTooLong).toBe(true);

    h.clock.advance(29 * 60_000);
    const second = (await pay(device, order.id)).json<Attempt>();
    expect(second.attemptId).not.toBe(first.attemptId);
    const fresh = await h.get(`/v1/orders/${order.id}`, dev(device));
    expect(fresh.json<Order>().pendingTooLong).toBe(false);
  });

  it('a failed initialise records the attempt, and the retry uses a new reference (PAY-002)', async () => {
    const { device, order } = await newOrder();
    h.paystack.failNextInitialize();
    const failed = await pay(device, order.id);
    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({ error: { code: 'PAY-002' } });
    const row = await one<{ status: string; reference: string }>(
      `SELECT status, reference FROM payment_attempts WHERE order_id = $1`,
      [order.id],
    );
    expect(row.status).toBe('failed');
    expect((await h.get(`/v1/orders/${order.id}`, dev(device))).json<Order>().status).toBe(
      'created',
    );

    const retry = await pay(device, order.id);
    expect(retry.statusCode).toBe(201);
    expect(retry.json<Attempt>().reference).not.toBe(row.reference);
    expect(retry.json<Attempt>().reference).toMatch(new RegExp(`^${order.orderNumber}-A2-`));
  });

  it('refuses to start a payment on a paid order (PAY-004)', async () => {
    const { device, order } = await newOrder();
    await h.sql.query(`UPDATE orders SET status = 'paid', paid_at = now() WHERE id = $1`, [
      order.id,
    ]);
    const res = await pay(device, order.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'PAY-004' } });
  });

  it('refuses while the store has no active Paystack subaccount (PAY-002)', async () => {
    const { device, order } = await newOrder();
    await h.sql.query(
      `UPDATE organisations SET paystack_subaccount_status = 'inactive' WHERE id = $1`,
      [fx.org],
    );
    try {
      const res = await pay(device, order.id);
      expect(res.statusCode).toBe(502);
      expect(res.json()).toMatchObject({ error: { code: 'PAY-002' } });
    } finally {
      await h.sql.query(
        `UPDATE organisations SET paystack_subaccount_status = 'active' WHERE id = $1`,
        [fx.org],
      );
    }
  });

  it('refuses a method switched off after the order was made (PAY-003)', async () => {
    const { device, order } = await newOrder();
    await h.sql.query(
      `UPDATE branch_settings SET channel_transfer_enabled = false WHERE branch_id = $1`,
      [fx.branch],
    );
    try {
      const res = await pay(device, order.id, 'bank_transfer');
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ error: { code: 'PAY-003' } });
    } finally {
      await h.sql.query(
        `UPDATE branch_settings SET channel_transfer_enabled = true WHERE branch_id = $1`,
        [fx.branch],
      );
    }
  });
});
