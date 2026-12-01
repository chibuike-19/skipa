// Stars (PRD 5.10, ST-01–10, M4): a registered shopper earns a star for a visit once they walk out
// clear or matched (none on mismatch), capped per store per WAT day; a paid refund takes it back;
// a guest who registers on the same phone claims the last 30 days; suspended shoppers earn nothing;
// the super admin publishes new rules as new versions.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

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
const prod = { bread: '', tv: '' };
const ids = { checker: '', manager: '', superAdmin: '' };
const BREAD = 60_000;
const TV = 3_000_000; // above the default price threshold: flagged at the exit

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}
const dev = (device: string) => ({ 'x-skipa-device': device });
const key = () => ({ 'idempotency-key': randomUUID() });
const newPhone = () => `0803${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;

/** A staff session on the test clock (tests move the clock past idle timeouts). */
async function signedIn(
  userId: string,
  surface: 'store' | 'admin' | 'exit',
  branchId: string | null = null,
) {
  const { headers } = await staffSession(h.sql, userId, surface, branchId);
  await h.sql.query(
    `UPDATE sessions SET last_seen_at = $2, absolute_expires_at = $2::timestamptz + interval '1 day'
      WHERE subject_id = $1`,
    [userId, h.clock.now()],
  );
  return headers;
}

/** Register a shopper on this device; their bearer headers and id. */
async function register(device: string, extra: Record<string, unknown> = {}) {
  const phone = newPhone();
  const otp = await h.post(
    '/v1/auth/otp',
    { destination: phone, purpose: 'shopper_register' },
    dev(device),
  );
  const { challengeId } = otp.json<{ challengeId: string }>();
  const code = await h.lastCode(`+234${phone.slice(1)}`);
  const verify = await h.post('/v1/auth/otp/verify', { challengeId, code }, dev(device));
  const res = await h.post(
    '/v1/auth/register',
    {
      registrationToken: verify.json<{ token: string }>().token,
      name: 'Chidi Okafor',
      privacyNoticeVersion: '2026-11',
      marketingConsent: false,
      ...extra,
    },
    dev(device),
  );
  expect(res.statusCode).toBe(201);
  const token = res.json<{ token: string }>().token;
  const me = await h.get('/v1/me', { ...dev(device), authorization: `Bearer ${token}` });
  return {
    headers: { ...dev(device), authorization: `Bearer ${token}` },
    shopperId: me.json<{ id: string }>().id,
  };
}

/** A paid order made with these headers (device, and the shopper if signed in). */
async function paid(headers: Record<string, string>, line: { productId: string; price: number }) {
  await h.sql.query(
    `INSERT INTO random_check_blocks (branch_id, organisation_id, rate_pct, block_size,
       selected_positions, next_position)
     VALUES ($1, $2, 5, 40, '{38,39}', 0)
     ON CONFLICT (branch_id) DO UPDATE SET selected_positions = '{38,39}', next_position = 0`,
    [fx.branch, fx.org],
  );
  await h.sql.query(`UPDATE branch_products SET price_synced_at = $1`, [h.clock.now()]);
  const ci = await h.post('/v1/check-ins', { qrCode }, headers);
  const created = await h.post(
    '/v1/orders',
    {
      sessionId: ci.json<{ sessionId: string }>().sessionId,
      channel: 'card',
      items: [{ productId: line.productId, quantity: 1, expectedUnitPriceKobo: line.price }],
    },
    { ...headers, ...key() },
  );
  expect(created.statusCode).toBe(201);
  const orderId = created.json<{ id: string }>().id;
  const pay = await h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { ...headers, ...key() },
  );
  const { attemptId, reference } = pay.json<{ attemptId: string; reference: string }>();
  h.paystack.settle(reference, 'success', { amountKobo: line.price });
  expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('paid');
  const { id: receiptId } = await one<{ id: string }>(
    `SELECT id FROM receipts WHERE order_id = $1`,
    [orderId],
  );
  const receipt = await h.get(`/v1/receipts/${receiptId}`, headers);
  return {
    orderId,
    receiptId,
    qrPayload: receipt.json<{ exit: { qrPayload: string } }>().exit.qrPayload,
  };
}

async function walkOut(qrPayload: string) {
  const checker = await signedIn(ids.checker, 'exit', fx.branch);
  return h.post('/v1/exit/lookups', { qrPayload }, { ...checker, ...key() });
}

const awardJobs = async (orderId: string) =>
  (
    await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'stars.award' AND data->>'orderId' = $1`,
      [orderId],
    )
  ).n;

const starsOf = async (headers: Record<string, string>) =>
  (await h.get('/v1/me/stars', headers)).json<{
    total: number;
    byStore: { organisationId: string; stars: number }[];
    recent: { delta: number; reason: string }[];
  }>();

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `stars-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}ST-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label) VALUES ($1, $2, $3, 'Main entrance')`,
    [fx.org, fx.branch, qrCode],
  );
  const { id: cat } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Groceries ${tag}`],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active) VALUES ($1, $2, $3, true)`,
    [fx.branch, cat, fx.org],
  );
  for (const [k, name, price] of [
    ['bread', 'Agege bread', BREAD],
    ['tv', 'Television', TV],
  ] as const) {
    const { id } = await one<{ id: string }>(
      `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id, weight_grams)
       VALUES ($1, $2, $3, $4, $5, 400) RETURNING id`,
      [fx.org, `P-${randomUUID()}`, `615${String(randomInt(0, 1e9)).padStart(10, '0')}`, name, cat],
    );
    prod[k] = id;
    await h.sql.query(
      `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty, price_synced_at)
       VALUES ($1, $2, $3, $4, 50, now())`,
      [fx.branch, id, fx.org, price],
    );
  }
  ids.checker = (await fx.user('exit_checker')).id;
  ids.manager = (await fx.user('store_manager')).id;
  ids.superAdmin = (await fx.user('super_admin', 'active', null)).id;
});

describe('earning (ST-01, ST-03, ST-05)', () => {
  it('ac-ST-01: a clear exit earns a star; the same store again that day earns nothing more', async () => {
    const shopper = await register(await h.device());
    const first = await paid(shopper.headers, { productId: prod.bread, price: BREAD });
    expect((await walkOut(first.qrPayload)).json<{ decision: string }>().decision).toBe('clear');
    expect(await awardJobs(first.orderId)).toBe(1);
    expect(await h.modules.stars.award(first.orderId)).toBe(1);
    expect(await h.modules.stars.award(first.orderId)).toBe(0); // a retried job adds nothing

    const second = await paid(shopper.headers, { productId: prod.bread, price: BREAD });
    await walkOut(second.qrPayload);
    expect(await h.modules.stars.award(second.orderId)).toBe(0); // ST-03: 1 a store a day

    const stars = await starsOf(shopper.headers);
    expect(stars.total).toBe(1);
    expect(stars.byStore).toEqual([expect.objectContaining({ organisationId: fx.org, stars: 1 })]);
    expect(stars.recent[0]).toMatchObject({ delta: 1, reason: 'visit' });
    // Guests have no stars screen.
    expect((await h.get('/v1/me/stars', dev(await h.device()))).statusCode).toBe(401);
  });

  it('a mismatch earns nothing (ST-01)', async () => {
    const shopper = await register(await h.device());
    const r = await paid(shopper.headers, { productId: prod.tv, price: TV });
    const d = (await walkOut(r.qrPayload)).json<{
      decision: string;
      checkId: string;
      items: { orderItemId: string }[];
    }>();
    expect(d.decision).toBe('flagged');
    const checker = await signedIn(ids.checker, 'exit', fx.branch);
    const done = await h.post(
      `/v1/exit/checks/${d.checkId}/complete`,
      {
        result: 'mismatch',
        tickedOrderItemIds: d.items.map((i) => i.orderItemId),
        mismatchReasons: ['extra_item'],
      },
      { ...checker, ...key() },
    );
    expect(done.statusCode).toBe(200);
    expect(await awardJobs(r.orderId)).toBe(0);
    expect(await h.modules.stars.award(r.orderId)).toBe(0);
  });

  it('a suspended shopper earns nothing', async () => {
    const shopper = await register(await h.device());
    const r = await paid(shopper.headers, { productId: prod.bread, price: BREAD });
    await walkOut(r.qrPayload);
    await h.sql.query(`UPDATE pii.shoppers SET status = 'suspended' WHERE id = $1`, [
      shopper.shopperId,
    ]);
    expect(await h.modules.stars.award(r.orderId)).toBe(0);
  });
});

describe('reversals (ST-06)', () => {
  it('ac-ST-06: a paid refund takes the visit’s star back, once', async () => {
    const shopper = await register(await h.device());
    const r = await paid(shopper.headers, { productId: prod.bread, price: BREAD });
    await walkOut(r.qrPayload);
    await h.modules.stars.award(r.orderId);
    expect((await starsOf(shopper.headers)).total).toBe(1);

    const refund = (
      await h.post(
        `/v1/receipts/${r.receiptId}/refund-requests`,
        { reason: 'wrong_price', clientRequestId: randomUUID() },
        { ...shopper.headers, ...key() },
      )
    ).json<{ id: string }>();
    const manager = await signedIn(ids.manager, 'store');
    await h.post(`/v1/store/refunds/${refund.id}/approve`, {}, { ...manager, ...key() });
    await h.post(
      `/v1/store/refunds/${refund.id}/payment`,
      { method: 'cash', paidAt: h.clock.now().toISOString() },
      { ...manager, ...key() },
    );
    const job = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'stars.reverse' AND data->>'orderId' = $1`,
      [r.orderId],
    );
    expect(job.n).toBe(1);
    expect(await h.modules.stars.reverse(r.orderId, 'refund_reversal')).toBe(1);
    expect(await h.modules.stars.reverse(r.orderId, 'refund_reversal')).toBe(0);
    const stars = await starsOf(shopper.headers);
    expect(stars.total).toBe(0);
    expect(stars.recent[0]).toMatchObject({ delta: -1, reason: 'refund_reversal' });
  });
});

describe('guest claim (ST-07)', () => {
  it('ac-ST-07: registering on the same phone claims the last 30 days of guest visits, if asked', async () => {
    const device = await h.device();
    const recent = await paid(dev(device), { productId: prod.bread, price: BREAD });
    await walkOut(recent.qrPayload);
    expect(await h.modules.stars.award(recent.orderId)).toBe(0); // a guest has no account yet
    const old = await paid(dev(device), { productId: prod.bread, price: BREAD });
    await walkOut(old.qrPayload);
    await h.sql.query(
      `UPDATE orders SET exited_at = exited_at - interval '31 days' WHERE id = $1`,
      [old.orderId],
    );

    const shopper = await register(device, { claimGuestStars: true });
    const stars = await starsOf(shopper.headers);
    expect(stars.total).toBe(1);
    expect(stars.recent).toEqual([expect.objectContaining({ delta: 1, reason: 'guest_claim' })]);

    // Without asking, nothing is claimed.
    const other = await h.device();
    const visit = await paid(dev(other), { productId: prod.bread, price: BREAD });
    await walkOut(visit.qrPayload);
    const plain = await register(other);
    expect((await starsOf(plain.headers)).total).toBe(0);
  });
});

describe('star rules (ST-02, ST-10)', () => {
  it('the super admin publishes a new version; tiers stay off', async () => {
    const admin = await signedIn(ids.superAdmin, 'admin');
    const current = (await h.get('/v1/admin/loyalty', admin)).json<{ version: number }>();
    expect(current.version).toBeGreaterThanOrEqual(1);
    const put = (body: object) =>
      h.app.inject({ method: 'PUT', url: '/v1/admin/loyalty', headers: admin, payload: body });
    const base = { perVisit: 1, dailyCapPerStore: 2, tiersEnabled: false };
    expect((await put({ ...base, version: current.version })).statusCode).toBe(409);
    expect(
      (await put({ ...base, version: current.version + 1, tiersEnabled: true })).statusCode,
    ).toBe(400);
    const saved = await put({ ...base, version: current.version + 1 });
    expect(saved.statusCode).toBe(200);
    expect((await h.get('/v1/admin/loyalty', admin)).json()).toMatchObject({
      version: current.version + 1,
      dailyCapPerStore: 2,
    });
    // Other test files share the database: remove the version this test added.
    await h.sql.query(`DELETE FROM star_rules WHERE version > $1`, [current.version]);
  });
});
