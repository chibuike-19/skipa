// The Paystack availability breaker (NF-05, AD §6.6): failing or timing-out Paystack calls switch
// Skipa to "pay at the till" (store page, search, check-in; PAY-001 on new orders and payments),
// payments already made are still confirmed, a probe closes it again, and a super admin can force
// either state.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ProviderError } from '../../../src/integrations/http.ts';
import { identityHarness, staffFixture, type IdentityHarness } from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
const tag = randomBytes(3).toString('hex');
let qrCode = '';
let malt = '';

const dev = (device: string) => ({ 'x-skipa-device': device });
const down = new ProviderError('paystack', 'HTTP 503', true, 503);
const slow = new ProviderError('paystack', 'timeout', true);

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

async function checkIn(device: string) {
  return h.post('/v1/check-ins', { qrCode }, dev(device));
}

function order(device: string, sessionId: string) {
  return h.post(
    '/v1/orders',
    {
      sessionId,
      channel: 'card',
      items: [{ productId: malt, quantity: 1, expectedUnitPriceKobo: 40_000 }],
    },
    { ...dev(device), 'idempotency-key': randomUUID() },
  );
}

function pay(device: string, orderId: string) {
  return h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { ...dev(device), 'idempotency-key': randomUUID() },
  );
}

/** A device with an order and a started payment. */
async function pending() {
  const device = await h.device();
  const sessionId = (await checkIn(device)).json<{ sessionId: string }>().sessionId;
  const orderId = (await order(device, sessionId)).json<{ id: string }>().id;
  const { attemptId, reference } = (await pay(device, orderId)).json<{
    attemptId: string;
    reference: string;
  }>();
  return { device, sessionId, orderId, attemptId, reference };
}

/** n verify calls that all end in `error`. */
async function failingVerifies(attemptId: string, n: number, error: ProviderError) {
  h.paystack.failVerifyWith(error);
  for (let i = 0; i < n; i++)
    await h.modules.payments.confirmations.verifyAttempt(attemptId).catch(() => undefined);
  h.paystack.recover();
}

const breaker = () => h.modules.payments.availability;

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `avail-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}AV-${String(randomInt(10, 99))}`;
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
  ({ id: malt } = await one<{ id: string }>(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id, weight_grams)
     VALUES ($1, $2, $3, 'Malt drink 33 cl', $4, 330) RETURNING id`,
    [fx.org, `P-${randomUUID()}`, `615${String(randomInt(0, 1e9)).padStart(10, '0')}`, cat],
  ));
  await h.sql.query(
    `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty,
       price_synced_at)
     VALUES ($1, $2, $3, 40000, 10, now())`,
    [fx.branch, malt, fx.org],
  );
});

beforeEach(async () => {
  // Test files share the database (one at a time); start each test from a clean, closed breaker.
  await h.sql.query('DELETE FROM paystack_calls');
  await breaker().force('auto', null);
  h.paystack.recover();
  await h.sql.query(`UPDATE branch_products SET price_synced_at = $2 WHERE branch_id = $1`, [
    fx.branch,
    h.clock.now(),
  ]);
});

afterAll(async () => {
  await breaker().force('auto', null);
});

describe('payments availability breaker (NF-05)', () => {
  it('is closed by default: the store is on and orders go through', async () => {
    const device = await h.device();
    const res = await checkIn(device);
    expect(res.json()).toMatchObject({ status: 'active', branch: { skipaStatus: 'on' } });
    expect((await breaker().tick())?.open).toBe(false);
  });

  it('opens when most Paystack calls fail, sending shoppers to the tills (PAY-001)', async () => {
    const p = await pending();
    await failingVerifies(p.attemptId, 4, down);
    const state = await breaker().tick();
    expect(state).toMatchObject({ open: true, available: false, mode: 'auto' });
    expect(state?.reason).toMatch(/Paystack calls failed in 2 minutes/);
    const alert = await one<{ severity: string; status: string }>(
      // The newest: the monitoring tests force the same breaker and may leave a resolved one.
      `SELECT severity, status FROM alerts WHERE dedupe_key = 'PAY-001:paystack'
        ORDER BY id DESC LIMIT 1`,
    );
    expect(alert).toEqual({ severity: 'critical', status: 'open' });

    // Store page, search and check-in say "pay at the till".
    const device = await h.device();
    const page = await h.get(`/v1/branches/${fx.branch}`, dev(device));
    expect(page.json()).toMatchObject({ skipaStatus: 'payments_unavailable' });
    // Search keeps on/off (its contract has no third state); the store page carries it.
    const search = await h.get(`/v1/stores?q=${encodeURIComponent(`avail-${tag}`)}`, dev(device));
    expect(search.json<{ skipaStatus: string }[]>()[0]?.skipaStatus).toBe('on');
    const ci = await checkIn(device);
    expect(ci.json()).toMatchObject({
      status: 'payments_unavailable',
      branch: { skipaStatus: 'payments_unavailable' },
    });

    // No new orders or charges.
    const sessionId = ci.json<{ sessionId: string }>().sessionId;
    const blocked = await order(device, sessionId);
    expect(blocked.statusCode).toBe(503);
    expect(blocked.json()).toMatchObject({ error: { code: 'PAY-001' } });
    expect((await pay(p.device, p.orderId)).statusCode).toBe(503);

    // A payment already made is still confirmed.
    h.paystack.settle(p.reference, 'success');
    expect(await h.modules.payments.confirmations.verifyAttempt(p.attemptId)).toBe('paid');
  });

  it('opens after 5 timeouts in a row even when most calls succeeded', async () => {
    const p = await pending();
    for (let i = 0; i < 6; i++) await h.modules.payments.confirmations.verifyAttempt(p.attemptId);
    await failingVerifies(p.attemptId, 5, slow);
    const state = await breaker().tick();
    expect(state).toMatchObject({ open: true, available: false });
    expect(state?.reason).toMatch(/timeouts in a row/);
  });

  it('does not open on fewer than 4 calls', async () => {
    const p = await pending(); // one successful initialise
    await failingVerifies(p.attemptId, 2, down);
    expect((await breaker().tick())?.open).toBe(false);
  });

  it('probes once a minute and closes when Paystack answers again', async () => {
    const p = await pending();
    await failingVerifies(p.attemptId, 4, down);
    expect((await breaker().tick())?.open).toBe(true);

    // Not yet time to probe.
    expect((await breaker().tick())?.open).toBe(true);
    // Probe while Paystack is still down: stays open, next probe in a minute.
    h.clock.advance(61_000);
    h.paystack.failVerifyWith(down);
    const still = await breaker().tick();
    expect(still?.open).toBe(true);
    expect(Date.parse(still?.nextProbeAt ?? '')).toBeGreaterThan(h.clock.now().getTime());

    h.paystack.recover();
    h.clock.advance(61_000);
    expect(await breaker().tick()).toMatchObject({ open: false, available: true });
    const alert = await one<{ status: string }>(
      `SELECT status FROM alerts WHERE dedupe_key = 'PAY-001:paystack' ORDER BY id DESC`,
    );
    expect(alert.status).toBe('resolved');
    // The failures from before the close do not open it again.
    expect((await breaker().tick())?.open).toBe(false);
    const device = await h.device();
    expect((await checkIn(device)).json()).toMatchObject({ status: 'active' });
  });

  it('a super admin can force either state, and set it back to automatic', async () => {
    expect(await breaker().force('forced_unavailable', null)).toMatchObject({
      available: false,
    });
    expect((await breaker().tick())?.available).toBe(false);
    const device = await h.device();
    const ci = await checkIn(device);
    expect(ci.json()).toMatchObject({ status: 'payments_unavailable' });
    const refused = await order(device, ci.json<{ sessionId: string }>().sessionId);
    expect(refused.json()).toMatchObject({ error: { code: 'PAY-001' } });

    // Forced available wins over an open breaker.
    await breaker().force('auto', null);
    const q = await pending();
    await failingVerifies(q.attemptId, 4, down);
    expect((await breaker().tick())?.open).toBe(true);
    expect(await breaker().force('forced_available', null)).toMatchObject({
      open: true,
      available: true,
    });
    expect((await checkIn(await h.device())).json()).toMatchObject({ status: 'active' });
  });
});
