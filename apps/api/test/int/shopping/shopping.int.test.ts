// Discovery (SH-26), check-in (SH-01, SH-02), cart quotes (SH-14–16, CART-004), unknown barcodes
// (SH-12, SH-13), ending and timing out sessions (SH-03), and tours (SH-31, SD-21, EX-12).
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
let ikBranch = '';
let lkQr = '';
let ikQr = '';
let offQr = '';
let retiredQr = '';
const prod: Record<'ok' | 'pricey' | 'tillOnly' | 'off' | 'stale' | 'noWeight', string> = {
  ok: '',
  pricey: '',
  tillOnly: '',
  off: '',
  stale: '',
  noWeight: '',
};

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const letters = () =>
  Array.from({ length: 3 }, () => String.fromCharCode(65 + randomInt(0, 26))).join('');

async function branch(code: string, options: { on: boolean; orgId?: string } = { on: true }) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status, skipa_enabled,
       opening_hours)
     VALUES ($1, $2, $3, '1 Street', 'Lekki', 'live', $4, $5) RETURNING id`,
    [
      options.orgId ?? fx.org,
      code,
      `Branch ${code} ${tag}`,
      options.on,
      JSON.stringify({ mon: [['08:00', '21:00']] }),
    ],
  );
  return id;
}

async function qr(branchId: string, code: string, active = true, orgId = fx.org) {
  const full = `QR-${code}-${letters()}-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label, active)
     VALUES ($1, $2, $3, 'Main entrance', $4)`,
    [orgId, branchId, full, active],
  );
  return full;
}

async function product(
  name: string,
  categoryId: string,
  options: { priceKobo?: number; weightGrams?: number | null; till?: boolean; staleHours?: number },
) {
  const barcode = `615${String(randomInt(0, 1_000_000_000)).padStart(10, '0')}`;
  const { id } = await one<{ id: string }>(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id, weight_grams,
       sold_through_skipa)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      fx.org,
      `P-${randomUUID()}`,
      barcode,
      name,
      categoryId,
      options.weightGrams === undefined ? 400 : options.weightGrams,
      options.till !== true,
    ],
  );
  await h.sql.query(
    `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty,
       price_synced_at)
     VALUES ($1, $2, $3, $4, 10, now() - make_interval(hours => $5))`,
    [fx.branch, id, fx.org, options.priceKobo ?? 50_000, options.staleHours ?? 0],
  );
  return id;
}

async function category(name: string, active: boolean) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, name],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
     VALUES ($1, $2, $3, $4)`,
    [fx.branch, id, fx.org, active],
  );
  return id;
}

const dev = (device: string) => ({ 'x-skipa-device': device });

async function checkIn(device: string, qrCode: string) {
  return h.post('/v1/check-ins', { qrCode }, dev(device));
}

async function newSession(device?: string) {
  const d = device ?? (await h.device());
  const res = await checkIn(d, lkQr);
  expect(res.statusCode).toBe(201);
  return { device: d, sessionId: res.json<{ sessionId: string }>().sessionId };
}

function putCart(device: string, sessionId: string, items: object[], lastScreen?: string) {
  return h.app.inject({
    method: 'PUT',
    url: `/v1/sessions/${sessionId}/cart`,
    headers: { 'x-skipa-client': 'shopper/1.0.0', ...dev(device) },
    payload: {
      items,
      clientUpdatedAt: new Date().toISOString(),
      ...(lastScreen !== undefined && { lastScreen }),
    },
  });
}

async function sessionRow(id: string) {
  return one<{
    status: string;
    end_reason: string | null;
    cart_item_count: number;
    cart_value_kobo: string;
    last_screen: string | null;
  }>(
    `SELECT status, end_reason, cart_item_count, cart_value_kobo, last_screen
       FROM shopping_sessions WHERE id = $1`,
    [id],
  );
}

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `shop-${tag}`);
  await h.sql.query(`UPDATE organisations SET name = $2 WHERE id = $1`, [fx.org, `Mart ${tag}`]);
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  ikBranch = await branch('IK');
  const offBranch = await branch('VI', { on: false });
  lkQr = await qr(fx.branch, 'LK');
  ikQr = await qr(ikBranch, 'IK');
  offQr = await qr(offBranch, 'VI');
  retiredQr = await qr(fx.branch, 'LK', false);

  const food = await category(`Food ${tag}`, true);
  const closed = await category(`Closed ${tag}`, false);
  prod.ok = await product('Malt', food, { priceKobo: 40_000 });
  prod.pricey = await product('Wine', food, { priceKobo: 9_000_000 });
  prod.tillOnly = await product('Oil', food, { till: true });
  prod.off = await product('Stout', closed, {});
  prod.stale = await product('Rice', food, { staleHours: 30 });
  prod.noWeight = await product('Bread', food, { weightGrams: null });
});

describe('discovery (SH-26)', () => {
  it('finds stores by name or area, with today’s hours and Skipa status', async () => {
    const device = await h.device();
    const res = await h.get(`/v1/stores?q=${encodeURIComponent(`mart ${tag}`)}`, dev(device));
    expect(res.statusCode).toBe(200);
    const found =
      res.json<
        { branchId: string; branchName: string; skipaStatus: string; openingHoursToday: string }[]
      >();
    expect(found.map((b) => b.branchId).sort()).toEqual(
      expect.arrayContaining([fx.branch, ikBranch]),
    );
    expect(found.find((b) => b.branchName === `Branch VI ${tag}`)?.skipaStatus).toBe('off');
    expect(found.find((b) => b.branchId === fx.branch)).toMatchObject({
      storeName: `Mart ${tag}`,
      skipaStatus: 'on',
      logoUrl: null,
    });
    expect(typeof found[0]?.openingHoursToday).toBe('string');

    const limited = await h.get(`/v1/stores?q=${encodeURIComponent(tag)}&limit=1`, dev(device));
    expect(limited.json<unknown[]>()).toHaveLength(1);
    // Percent signs are text, not wildcards.
    const literal = await h.get(`/v1/stores?q=%25%25${tag}`, dev(device));
    expect(literal.json<unknown[]>()).toEqual([]);
    expect((await h.get(`/v1/stores?q=${'x'.repeat(101)}`, dev(device))).statusCode).toBe(400);
    expect((await h.get('/v1/stores')).statusCode).toBe(401);
  });

  it('shows the store page of a trading branch only', async () => {
    const device = await h.device();
    const page = await h.get(`/v1/branches/${fx.branch}`, dev(device));
    expect(page.statusCode).toBe(200);
    expect(page.json()).toMatchObject({ branchId: fx.branch, skipaStatus: 'on' });
    expect((await h.get(`/v1/branches/${randomUUID()}`, dev(device))).statusCode).toBe(404);
    const onboarding = await branch('OB');
    await h.sql.query(`UPDATE branches SET status = 'onboarding' WHERE id = $1`, [onboarding]);
    expect((await h.get(`/v1/branches/${onboarding}`, dev(device))).statusCode).toBe(404);
  });
});

describe('check-in (SH-01, SH-02)', () => {
  it('opens a session with the store, limits, channels and catalogue version', async () => {
    const device = await h.device();
    const res = await checkIn(device, lkQr);
    expect(res.statusCode).toBe(201);
    const body = res.json<{ sessionId: string; catalogueVersion: number }>();
    expect(body).toMatchObject({
      status: 'active',
      branch: { branchId: fx.branch, storeName: `Mart ${tag}`, skipaStatus: 'on' },
      limits: { maxValueKobo: 15_000_000, maxItems: 30 },
      paymentChannels: ['card', 'bank_transfer', 'ussd'],
      exitWindowMinutes: expect.any(Number) as number,
      sessionTimeoutMinutes: 60,
    });
    expect(body.catalogueVersion).toBeGreaterThanOrEqual(1);
    const event = await one<{ properties: { new_device: boolean } }>(
      `SELECT properties FROM analytics.events WHERE event_name = 'session_started'
         AND session_id = $1`,
      [body.sessionId],
    );
    expect(event.properties.new_device).toBe(true);

    // The same QR again resumes the session.
    const again = await checkIn(device, lkQr);
    expect(again.json<{ sessionId: string }>().sessionId).toBe(body.sessionId);

    // Another branch: the first session ends, a new one starts.
    const other = await checkIn(device, ikQr);
    expect(other.statusCode).toBe(201);
    expect(other.json<{ sessionId: string }>().sessionId).not.toBe(body.sessionId);
    expect(await sessionRow(body.sessionId)).toMatchObject({ status: 'ended', end_reason: 'left' });
    const second = await one<{ properties: { new_device: boolean } }>(
      `SELECT properties FROM analytics.events WHERE event_name = 'session_started'
         AND session_id = $1`,
      [other.json<{ sessionId: string }>().sessionId],
    );
    expect(second.properties.new_device).toBe(false);
  });

  it('records a visit to a switched-off branch and says so', async () => {
    const res = await checkIn(await h.device(), offQr);
    expect(res.statusCode).toBe(201);
    const body = res.json<{ sessionId: string; status: string; catalogueVersion: number }>();
    expect(body).toMatchObject({ status: 'switched_off', catalogueVersion: 0 });
    expect(await sessionRow(body.sessionId)).toMatchObject({
      status: 'ended',
      end_reason: 'switched_off',
    });
  });

  it('refuses unknown and retired codes, malformed codes, and callers without a device', async () => {
    const device = await h.device();
    const unknown = await checkIn(device, 'QR-ZZ-NOP-01');
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ error: { details: { reason: 'unknown_code' } } });
    expect((await checkIn(device, retiredQr)).statusCode).toBe(400);
    expect((await checkIn(device, 'not-a-code')).statusCode).toBe(400);
    expect((await h.post('/v1/check-ins', { qrCode: lkQr })).statusCode).toBe(401);
  });
});

describe('cart quotes (SH-14–16, CART-004)', () => {
  it('prices the cart, merges lines, reports price changes and what cannot be bought', async () => {
    const { device, sessionId } = await newSession();
    const res = await putCart(
      device,
      sessionId,
      [
        { productId: prod.ok, quantity: 2, expectedUnitPriceKobo: 35_000 },
        { productId: prod.ok, quantity: 1 },
        { productId: prod.tillOnly, quantity: 1 },
        { productId: prod.off, quantity: 1 },
        { productId: prod.stale, quantity: 1 },
        { productId: prod.noWeight, quantity: 1 },
        { productId: randomUUID(), quantity: 1 },
      ],
      'cart',
    );
    expect(res.statusCode).toBe(200);
    const quote = res.json<{ blocked: { productId: string; reason: string }[] }>();
    expect(quote).toMatchObject({
      lines: [
        {
          productId: prod.ok,
          name: 'Malt',
          quantity: 3,
          unitPriceKobo: 40_000,
          lineTotalKobo: 120_000,
        },
      ],
      itemCount: 3,
      totalKobo: 120_000,
      priceChanges: [{ productId: prod.ok, oldPriceKobo: 35_000, newPriceKobo: 40_000 }],
      limitExceeded: null,
    });
    expect(Object.fromEntries(quote.blocked.map((b) => [b.productId, b.reason]))).toMatchObject({
      [prod.tillOnly]: 'till_only',
      [prod.off]: 'category_off',
      [prod.stale]: 'price_updating',
      [prod.noWeight]: 'not_ready',
    });
    expect(quote.blocked).toHaveLength(5);
    expect(await sessionRow(sessionId)).toMatchObject({
      cart_item_count: 3,
      cart_value_kobo: '120000',
      last_screen: 'cart',
    });
  });

  it('flags carts over the value or item limit', async () => {
    const { device, sessionId } = await newSession();
    const value = await putCart(device, sessionId, [{ productId: prod.pricey, quantity: 2 }]);
    expect(value.json()).toMatchObject({ limitExceeded: 'value', totalKobo: 18_000_000 });
    const items = await putCart(device, sessionId, [{ productId: prod.ok, quantity: 31 }]);
    expect(items.json()).toMatchObject({ limitExceeded: 'items', itemCount: 31 });
  });

  it("hides other devices' sessions and refuses ended ones", async () => {
    const { device, sessionId } = await newSession();
    const stranger = await putCart(await h.device(), sessionId, []);
    expect(stranger.statusCode).toBe(404);
    const end = await h.post(`/v1/sessions/${sessionId}/end`, {}, dev(device));
    expect(end.statusCode).toBe(204);
    expect(await sessionRow(sessionId)).toMatchObject({ status: 'ended', end_reason: 'left' });
    const after = await putCart(device, sessionId, []);
    expect(after.statusCode).toBe(409);
    expect(after.json()).toMatchObject({ error: { code: 'CART-001' } });
    // Ending twice is fine; someone else's session does not exist.
    expect((await h.post(`/v1/sessions/${sessionId}/end`, {}, dev(device))).statusCode).toBe(204);
    expect(
      (await h.post(`/v1/sessions/${sessionId}/end`, {}, dev(await h.device()))).statusCode,
    ).toBe(404);
  });

  it('ends the session when the branch is switched off mid-shop (CART-002)', async () => {
    const device = await h.device();
    const res = await checkIn(device, ikQr);
    const { sessionId } = res.json<{ sessionId: string }>();
    await h.sql.query(`UPDATE branches SET skipa_enabled = false WHERE id = $1`, [ikBranch]);
    try {
      const cart = await putCart(device, sessionId, []);
      expect(cart.statusCode).toBe(409);
      expect(cart.json()).toMatchObject({ error: { code: 'CART-002' } });
      expect(await sessionRow(sessionId)).toMatchObject({
        status: 'ended',
        end_reason: 'switched_off',
      });
      expect((await putCart(device, sessionId, [])).json()).toMatchObject({
        error: { code: 'CART-002' },
      });
    } finally {
      await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [ikBranch]);
    }
  });
});

describe('unknown barcodes (SH-12, SH-13)', () => {
  it('stores each event once, even when the phone resends the queue', async () => {
    const { device, sessionId } = await newSession();
    const event = {
      clientEventId: randomUUID(),
      barcode: '6159999999999',
      reason: 'not_found',
      typed: true,
      scannedAt: new Date(Date.now() + 86_400_000).toISOString(),
    };
    const send = () =>
      h.post(`/v1/sessions/${sessionId}/unknown-barcodes`, { items: [event] }, dev(device));
    expect((await send()).statusCode).toBe(202);
    await h.post(`/v1/sessions/${sessionId}/end`, {}, dev(device));
    // Accepted after the session ended: offline queues flush late.
    expect((await send()).statusCode).toBe(202);
    const { rows } = await h.sql.query<{ branch_id: string; typed: boolean; scanned_at: Date }>(
      `SELECT branch_id, typed, scanned_at FROM unknown_barcodes WHERE client_event_id = $1`,
      [event.clientEventId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.branch_id).toBe(fx.branch);
    // A phone clock in the future is clamped to now.
    expect((rows[0]?.scanned_at.getTime() ?? 0) <= Date.now() + 1_000).toBe(true);
  });

  it('refuses bad barcodes and other devices', async () => {
    const { device, sessionId } = await newSession();
    const item = {
      clientEventId: randomUUID(),
      barcode: '12ab',
      reason: 'not_found',
      typed: true,
      scannedAt: new Date().toISOString(),
    };
    const bad = await h.post(
      `/v1/sessions/${sessionId}/unknown-barcodes`,
      { items: [item] },
      dev(device),
    );
    expect(bad.statusCode).toBe(400);
    const other = await h.post(
      `/v1/sessions/${sessionId}/unknown-barcodes`,
      { items: [{ ...item, barcode: '12345678' }] },
      dev(await h.device()),
    );
    expect(other.statusCode).toBe(404);
  });
});

describe('session timeout (SH-03)', () => {
  it("ends idle sessions after the branch's timeout; carts with items count as abandoned", async () => {
    const empty = await newSession();
    const full = await newSession();
    await putCart(full.device, full.sessionId, [{ productId: prod.ok, quantity: 1 }]);
    const fresh = await newSession();
    await h.sql.query(
      `UPDATE shopping_sessions SET last_activity_at = now() - interval '61 minutes'
        WHERE id = ANY($1)`,
      [[empty.sessionId, full.sessionId]],
    );
    expect(await h.modules.shopping.timeOutIdleSessions()).toBeGreaterThanOrEqual(2);
    expect(await sessionRow(empty.sessionId)).toMatchObject({
      status: 'ended',
      end_reason: 'timeout',
    });
    expect(await sessionRow(full.sessionId)).toMatchObject({
      status: 'abandoned',
      end_reason: 'timeout',
    });
    expect((await sessionRow(fresh.sessionId)).status).toBe('active');
    const cart = await putCart(full.device, full.sessionId, []);
    expect(cart.json()).toMatchObject({ error: { code: 'CART-001' } });
  });

  it('uses a longer branch timeout when the store set one', async () => {
    const s = await newSession();
    await h.sql.query(
      `INSERT INTO branch_settings (branch_id, organisation_id, session_timeout_minutes)
       VALUES ($1, $2, 120)
       ON CONFLICT (branch_id) DO UPDATE SET session_timeout_minutes = 120`,
      [fx.branch, fx.org],
    );
    try {
      await h.sql.query(
        `UPDATE shopping_sessions SET last_activity_at = now() - interval '90 minutes' WHERE id = $1`,
        [s.sessionId],
      );
      await h.modules.shopping.timeOutIdleSessions();
      expect((await sessionRow(s.sessionId)).status).toBe('active');
    } finally {
      await h.sql.query(
        `UPDATE branch_settings SET session_timeout_minutes = 60 WHERE branch_id = $1`,
        [fx.branch],
      );
    }
  });
});

describe('tours (SH-31, SD-21, EX-12)', () => {
  const put = (key: string, body: object, headers: Record<string, string>) =>
    h.app.inject({
      method: 'PUT',
      url: `/v1/tours/${key}`,
      headers: { 'x-skipa-client': 'shopper/1.0.0', ...headers },
      payload: body,
    });

  it('saves shopper tours on the device and staff tours on the user', async () => {
    const device = await h.device();
    expect(
      (await put('skipa_home', { status: 'seen', stepReached: 2 }, dev(device))).statusCode,
    ).toBe(204);
    expect(
      (await put('skipa_home', { status: 'completed', stepReached: 5, replay: false }, dev(device)))
        .statusCode,
    ).toBe(204);
    const { rows } = await h.sql.query<{
      subject_type: string;
      status: string;
      step_reached: number;
    }>(
      `SELECT subject_type, status, step_reached FROM tour_progress
        WHERE tour_key = 'skipa_home' AND subject_type = 'device' AND subject_id = $1`,
      [h.modules.auth.devices.verify(device)],
    );
    expect(rows[0]).toEqual({ subject_type: 'device', status: 'completed', step_reached: 5 });

    const manager = await fx.user('store_manager');
    const staff = (await staffSession(h.sql, manager.id)).headers;
    expect((await put('dashboard', { status: 'skipped', stepReached: 1 }, staff)).statusCode).toBe(
      204,
    );
    const saved = await one<{ status: string }>(
      `SELECT status FROM tour_progress WHERE subject_type = 'user' AND subject_id = $1
          AND tour_key = 'dashboard'`,
      [manager.id],
    );
    expect(saved.status).toBe('skipped');
  });

  it('refuses tours of another app, bad steps and anonymous callers', async () => {
    const device = await h.device();
    expect(
      (await put('dashboard', { status: 'seen', stepReached: 1 }, dev(device))).statusCode,
    ).toBe(404);
    expect(
      (await put('skipa_home', { status: 'seen', stepReached: 99 }, dev(device))).statusCode,
    ).toBe(400);
    expect((await put('skipa_home', { status: 'seen', stepReached: 1 }, {})).statusCode).toBe(401);
  });
});
