// Reports (PRD 13.3, 13.4, AN-08–10) and the loss programme for pilot stores (SD-07, CT-08, D-21):
// store reports from our own tables, branch-scoped and bucketed in WAT, with their definitions;
// platform reports across stores; baselines, weekly counts against them, the loss report and the
// Monday email to head office. Paid-plan stores never get the loss programme (CS-07).
import { randomBytes } from 'node:crypto';

import { addWatDays, startOfWatDay, watDate, type WatDate } from '@skipa/domain/time';
import { weekStartOf } from '@skipa/domain/reports';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const fx = {
  org: '',
  lk: '',
  ik: '',
  device: '',
  device2: '',
  category: '',
  product: '',
  checker: '',
};
let ho: Record<string, string>;
let manager: Record<string, string>;
let admin: Record<string, string>;
let DAY: WatDate;
let LAST_WEEK: WatDate;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}
const id = async (sql: string, params: unknown[]) => (await one<{ id: string }>(sql, params)).id;

type Report = {
  report: string;
  from: string;
  to: string;
  series: { key: string; points: { x: string; y: number }[] }[];
  totals: Record<string, unknown>;
  definitions?: Record<string, string>;
};

/** A paid order at `branch`, at `at`, with one line of the test category. */
async function order(
  branch: string,
  at: Date,
  total: number,
  opts: { shopper?: boolean; session?: string } = {},
) {
  const orderId = await id(
    `INSERT INTO orders (organisation_id, branch_id, device_id, session_id, shopper_id, order_number,
       status, item_count, total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at,
       exited_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'exited', 1, $7, 0, 0, $6, $8, $8) RETURNING id`,
    [
      fx.org,
      branch,
      fx.device,
      opts.session ?? null,
      opts.shopper
        ? randomBytes(16)
            .toString('hex')
            .replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5')
        : null,
      `RPT-${tag}-${randomBytes(3).toString('hex')}`,
      total,
      at,
    ],
  );
  await h.sql.query(
    `INSERT INTO order_items (order_id, organisation_id, product_id, name, category_id, category_name,
       check_level, extra_checks, unit_price_kobo, quantity, line_total_kobo, weight_grams)
     VALUES ($1, $2, $3, 'Rice 5kg', $4, 'Groceries', 'standard', false, $5, 1, $5, 5000)`,
    [orderId, fx.org, fx.product, fx.category, total],
  );
  await h.sql.query(
    `INSERT INTO payment_attempts (order_id, organisation_id, reference, idempotency_key,
       channel_requested, amount_kobo, subaccount_code, transaction_charge_kobo, status, created_at,
       verified_at)
     VALUES ($1, $2, $3, $3, 'card', $4, 'ACCT_x', 0, 'success', $5, $5::timestamptz + interval '20 seconds')`,
    [orderId, fx.org, `REF-${orderId}`, total, at],
  );
  return orderId;
}

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, `reports-${tag}`);
  fx.org = f.org;
  fx.lk = f.branch;
  fx.ik = await id(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
     VALUES ($1, 'IK', 'Ikeja', '1 Street', 'Ikeja', 'live') RETURNING id`,
    [f.org],
  );
  fx.device = await id(
    `INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`,
    [],
  );
  fx.device2 = await id(
    `INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`,
    [],
  );
  fx.category = await id(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', 'Groceries', 'standard', 'standard') RETURNING id`,
    [f.org],
  );
  fx.product = await id(
    `INSERT INTO products (organisation_id, pos_product_id, name) VALUES ($1, 'P-1', 'Rice 5kg') RETURNING id`,
    [f.org],
  );
  fx.checker = (await f.user('exit_checker')).id;
  manager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  admin = (await staffSession(h.sql, (await f.user('super_admin', 'active', null)).id, 'admin'))
    .headers;

  const today = watDate(h.clock.now());
  DAY = addWatDays(today, -2);
  LAST_WEEK = addWatDays(weekStartOf(today), -7);
  const at = (hour: number) => new Date(startOfWatDay(DAY).getTime() + hour * 3_600_000);

  const sessions: string[] = [];
  for (const [branch, device] of [
    [fx.lk, fx.device],
    [fx.lk, fx.device],
    [fx.lk, fx.device2],
    [fx.ik, fx.device2],
  ] as const)
    sessions.push(
      await id(
        `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, entry_point, status,
           started_at, last_activity_at)
         VALUES ($1, $2, $3, 'store_qr', 'paid', $4, $4) RETURNING id`,
        [fx.org, branch, device, at(10)],
      ),
    );
  for (const [session, name] of [
    [sessions[0], 'product_scanned'],
    [sessions[1], 'product_scanned'],
    [sessions[0], 'checkout_started'],
  ] as const)
    await h.sql.query(
      `INSERT INTO analytics.events (event_name, occurred_at, source, session_id, organisation_id,
         app, app_version, platform)
       VALUES ($1, $2, 'client', $3, $4, 'shopper', '1', 'web')`,
      [name, at(10), session, fx.org],
    );
  await order(fx.lk, at(11), 300_000, { shopper: true, session: sessions[0] });
  await order(fx.lk, at(15), 100_000);
  await order(fx.ik, at(12), 50_000);
  for (const [result, decision, random] of [
    ['clear', 'clear', false],
    ['mismatch', 'flagged', true],
  ] as const)
    await h.sql.query(
      `INSERT INTO exit_checks (organisation_id, branch_id, checker_user_id, lookup_method,
         lookup_value_masked, decision, random_check, result, started_at, completed_at)
       VALUES ($1, $2, $3, 'qr', 'RC-•••', $4, $5, $6, $7, $7)`,
      [fx.org, fx.lk, fx.checker, decision, random, result, at(16)],
    );
});

describe('store reports (13.3)', () => {
  it('sales by day: zero-filled buckets in WAT, totals, rates and their definitions', async () => {
    const res = await h.get(`/v1/store/analytics/sales?from=${addWatDays(DAY, -1)}&to=${DAY}`, ho);
    expect(res.statusCode).toBe(200);
    const r = res.json<Report>();
    expect(r.series.find((s) => s.key === 'receipts')?.points).toEqual([
      { x: addWatDays(DAY, -1), y: 0 },
      { x: DAY, y: 3 },
    ]);
    expect(r.totals).toMatchObject({ receipts: 3, sales_kobo: 450_000, avg_basket_kobo: 150_000 });
    expect(r.definitions).toHaveProperty('receipts');

    const mine = (
      await h.get(`/v1/store/analytics/sales?from=${DAY}&to=${DAY}`, manager)
    ).json<Report>();
    expect(mine.totals).toMatchObject({ receipts: 2, sales_kobo: 400_000 });
    expect((await h.get(`/v1/store/analytics/sales?branchId=${fx.ik}`, manager)).statusCode).toBe(
      403,
    );
    expect((await h.get('/v1/store/analytics/sales?granularity=month', ho)).statusCode).toBe(400);
  });

  it('every store report answers from our own tables', async () => {
    const get = async (report: string, extra = '') =>
      (
        await h.get(`/v1/store/analytics/${report}?from=${DAY}&to=${DAY}${extra}`, ho)
      ).json<Report>();
    expect((await get('traffic')).totals).toMatchObject({ sessions: 4, visitors: 2 });
    expect((await get('funnel')).totals).toMatchObject({
      sessions: 4,
      scanned: 2,
      checkout: 1,
      paid: 1,
      exited: 1,
      conversion_rate: 0.25,
    });
    expect((await get('exit_loss')).totals).toMatchObject({
      checks: 2,
      flagged: 1,
      random: 1,
      mismatches: 1,
      mismatch_rate: 0.5,
    });
    expect((await get('payments')).totals).toMatchObject({
      succeeded: 3,
      failed: 0,
      success_rate: 1,
      avg_confirm_s: 20,
      byChannel: [{ channel: 'card', succeeded: 3, failed: 0 }],
    });
    expect((await get('shoppers')).totals).toMatchObject({ registered: 1, guest: 2 });
    expect((await get('products')).totals).toMatchObject({
      items_sold: 3,
      top: [{ name: 'Rice 5kg', quantity: 3, salesKobo: 450_000 }],
    });
    expect((await get('support')).totals).toMatchObject({ tickets: 0, resolved: 0 });

    const hourly = await get('sales', '&granularity=hour');
    const receipts = hourly.series.find((s) => s.key === 'receipts')?.points ?? [];
    expect(receipts).toHaveLength(24);
    expect(receipts.filter((p) => p.y > 0).map((p) => p.x)).toEqual([
      `${DAY}T11:00`,
      `${DAY}T12:00`,
      `${DAY}T15:00`,
    ]);
  });
});

describe('platform reports (13.4)', () => {
  it('every platform report answers, store comparison by store name; stores cannot read them', async () => {
    for (const report of [
      'growth',
      'engagement',
      'conversion',
      'revenue',
      'product_health',
      'store_comparison',
      'skipa_home',
      'loss',
    ]) {
      const res = await h.get(`/v1/admin/analytics/${report}?from=${DAY}&to=${DAY}`, admin);
      expect(res.statusCode, report).toBe(200);
    }
    const comparison = (
      await h.get(`/v1/admin/analytics/store_comparison?from=${DAY}&to=${DAY}`, admin)
    ).json<Report>();
    expect(comparison.series.find((s) => s.key === `Org reports-${tag}`)?.points).toEqual([
      { x: DAY, y: 450_000 },
    ]);
    expect((await h.get('/v1/admin/analytics/revenue', ho)).statusCode).toBe(403);
  });
});

describe('loss programme (SD-07, CT-08, D-21)', () => {
  it('baseline, weekly count with Skipa sales from receipts, and the report against baseline + margin', async () => {
    const baseline = await h.post(
      '/v1/store/baselines',
      {
        branchId: fx.lk,
        categoryId: fx.category,
        periodStart: '2026-09-01',
        periodEnd: '2026-09-30',
        salesKobo: 10_000_000,
        lossKobo: 200_000, // 2%
      },
      ho,
    );
    expect(baseline.statusCode).toBe(201);

    const week = weekStartOf(DAY);
    const count = (body: Record<string, unknown>, headers = manager) =>
      h.post(
        '/v1/store/loss-counts',
        { branchId: fx.lk, categoryId: fx.category, ...body },
        headers,
      );
    expect((await count({ weekStart: addWatDays(week, 1), lossKobo: 1 })).statusCode).toBe(400);
    expect((await count({ weekStart: week, lossKobo: 24_000 })).statusCode).toBe(201);
    expect((await count({ weekStart: week, lossKobo: 1 })).statusCode).toBe(409);
    const stored = await one<{ skipa_sales_kobo: string }>(
      `SELECT skipa_sales_kobo FROM loss_counts WHERE branch_id = $1 AND week_start = $2`,
      [fx.lk, week],
    );
    expect(Number(stored.skipa_sales_kobo)).toBe(400_000);

    const report = (await h.get(`/v1/store/loss-report?weekStart=${week}`, ho)).json<Report>();
    expect(report.totals.categories).toEqual([
      expect.objectContaining({
        categoryName: 'Groceries',
        lossKobo: 24_000,
        skipaSalesKobo: 400_000,
        lossRateBps: 600, // 6% > 2% + 3%
        allowedBps: 500,
        status: 'over',
      }),
    ]);
    expect(report.series[0]?.points).toHaveLength(8);
    expect(report.totals.over).toBe(1);
  });

  it('paid-plan stores never get the loss programme (CS-07)', async () => {
    const paid = await staffFixture(h.sql, `reports-paid-${tag}`);
    await h.sql.query(`UPDATE organisations SET plan = 'paid' WHERE id = $1`, [paid.org]);
    const paidHo = (await staffSession(h.sql, (await paid.user('head_office_admin')).id)).headers;
    const category = await id(
      `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
       VALUES ($1, 'custom', 'Groceries', 'standard', 'standard') RETURNING id`,
      [paid.org],
    );
    expect((await h.get('/v1/store/loss-report', paidHo)).statusCode).toBe(403);
    expect(
      (
        await h.post(
          '/v1/store/baselines',
          {
            branchId: paid.branch,
            categoryId: category,
            periodStart: '2026-09-01',
            periodEnd: '2026-09-30',
            salesKobo: 1,
            lossKobo: 0,
          },
          paidHo,
        )
      ).statusCode,
    ).toBe(403);
  });

  it('Monday 08:00: head office gets last week, pilot stores only', async () => {
    // Last week's count, so the email has a line.
    await h.sql.query(
      `INSERT INTO loss_counts (organisation_id, branch_id, category_id, week_start, skipa_sales_kobo,
         loss_kobo, source) VALUES ($1, $2, $3, $4, 1000000, 30000, 'store_entry')
       ON CONFLICT DO NOTHING`,
      [fx.org, fx.lk, fx.category, LAST_WEEK],
    );
    expect(await h.modules.reporting.sendWeeklyLoss(fx.org)).toBe(1);
    // SD-Email "weekly": loss against baseline, tiles and categories in the HTML part.
    const [ho] = (
      await h.sql.query<{ email: string }>(
        `SELECT email FROM users WHERE organisation_id = $1 AND role = 'head_office_admin'
           AND status = 'active'`,
        [fx.org],
      )
    ).rows;
    const message = await h.lastMessage(ho?.email ?? '');
    expect(message?.subject).toMatch(
      /^Pilot loss report · \d{1,2}( [A-Z][a-z]{2})?–\d{1,2} [A-Z][a-z]{2} · /,
    );
    expect(message?.html).toContain('Loss this week');
    expect(message?.html).toContain('Loss per category vs baseline');
    expect(message?.text).not.toContain('OVER');
    await h.sql.query(`DELETE FROM pgboss.job WHERE name = 'reports.weekly_loss'`);
    await h.modules.reporting.scheduleWeeklyLoss();
    const queued = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'reports.weekly_loss'
         AND data->>'organisationId' = $1`,
      [fx.org],
    );
    expect(queued.n).toBe(1);
  });
});

describe('breakdowns beside each chart (frontend gaps 52–60, 91–95)', () => {
  const at = (hour: number) => new Date(startOfWatDay(DAY).getTime() + hour * 3_600_000);
  const letters = () =>
    Array.from({ length: 4 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
      '',
    );
  let lkOrder = '';
  let ikOrder = '';
  let shopperOrder = '';

  beforeAll(async () => {
    const pick = async (total: number) =>
      id(
        `SELECT id FROM orders WHERE organisation_id = $1 AND total_kobo = $2 AND paid_at = ANY($3)`,
        [fx.org, total, [at(11), at(12), at(15)]],
      );
    shopperOrder = await pick(300_000);
    lkOrder = await pick(100_000);
    ikOrder = await pick(50_000);

    // A day earlier, for "What stands out": sales 100,000 then 450,000 on DAY.
    await order(fx.lk, new Date(at(11).getTime() - 86_400_000), 100_000);

    // Gap 52, 53: a cart left at the door sign by a new device; `device` came 10 days before.
    const qr = await id(
      `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
       VALUES ($1, $2, $3, 'Door') RETURNING id`,
      [fx.org, fx.lk, `QR-${letters()}-DOR-01`],
    );
    const device3 = await id(
      `INSERT INTO devices (platform, app_version, browser) VALUES ('web', '1', 'chrome') RETURNING id`,
      [],
    );
    const left = await id(
      `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, qr_code_id, entry_point,
         status, cart_item_count, last_screen, started_at, last_activity_at, ended_at, end_reason)
       VALUES ($1, $2, $3, $4, 'store_qr', 'abandoned', 2, 'cart', $5, $5, $5, 'timeout') RETURNING id`,
      [fx.org, fx.lk, device3, qr, at(9)],
    );
    await h.sql.query(
      `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, entry_point, status,
         started_at, last_activity_at)
       VALUES ($1, $2, $3, 'store_qr', 'paid', $4, $4)`,
      [fx.org, fx.lk, fx.device, new Date(at(10).getTime() - 10 * 86_400_000)],
    );
    for (const [name, properties] of [
      ['web_app_loaded', { load_ms: 1200 }],
      ['product_scanned', { scan_ms: 300 }],
    ] as const)
      await h.sql.query(
        `INSERT INTO analytics.events (event_name, occurred_at, source, session_id, organisation_id,
           app, app_version, platform, network_type, properties)
         VALUES ($1, $2, 'client', $3, $4, 'shopper', '1', 'web', '4g', $5)`,
        [name, at(9), left, fx.org, JSON.stringify(properties)],
      );

    // Gap 55: a barcode the store lacks (twice, once typed) and a till-only product.
    await h.sql.query(
      `INSERT INTO products (organisation_id, pos_product_id, name, barcode)
       VALUES ($1, 'P-2', 'Cigarettes', '87654321')`,
      [fx.org],
    );
    for (const [barcode, reason, typed] of [
      ['12345678', 'not_found', false],
      ['12345678', 'not_found', true],
      ['87654321', 'category_off', false],
    ] as const)
      await h.sql.query(
        `INSERT INTO unknown_barcodes (organisation_id, branch_id, barcode, reason, typed, scanned_at,
           client_event_id) VALUES ($1, $2, $3, $4, $5, $6, gen_random_uuid())`,
        [fx.org, fx.lk, barcode, reason, typed, at(10)],
      );

    // Gap 56: the mismatch's reason.
    await h.sql.query(
      `UPDATE exit_checks SET mismatch_reasons = '{item_not_scanned}'
        WHERE organisation_id = $1 AND result = 'mismatch'`,
      [fx.org],
    );

    // Gap 57: a declined and an abandoned attempt, a refund Skipa bore, a lost chargeback.
    for (const [status, response] of [
      ['failed', 'Declined'],
      ['abandoned', null],
    ] as const)
      await h.sql.query(
        `INSERT INTO payment_attempts (order_id, organisation_id, reference, idempotency_key,
           channel_requested, amount_kobo, subaccount_code, transaction_charge_kobo, status,
           gateway_response, created_at)
         VALUES ($1, $2, $3, $3, 'card', 100000, 'ACCT_x', 0, $4, $5, $6)`,
        [lkOrder, fx.org, `REF-${randomBytes(6).toString('hex')}`, status, response, at(10)],
      );
    await h.sql.query(
      `INSERT INTO refunds (organisation_id, branch_id, order_id, origin, reason, amount_kobo, status,
         needs_head_office, payment_method, paid_at, recorded_by, recorded_at, liability)
       VALUES ($1, $2, $3, 'store_initiated', 'wrong_price', 100000, 'paid', false, 'cash', $4, $5, $4,
         'skipa')`,
      [fx.org, fx.lk, lkOrder, at(17), fx.checker],
    );
    await h.sql.query(
      `INSERT INTO disputes (organisation_id, order_id, payment_attempt_id, paystack_dispute_id,
         amount_kobo, status, due_at, resolved_at, created_at)
       SELECT $1, $2, a.id, $3, 50000, 'lost', $4, $4, $4
         FROM payment_attempts a WHERE a.order_id = $2 AND a.status = 'success'`,
      [fx.org, ikOrder, Math.floor(Math.random() * 1e12), at(13)],
    );

    // Gap 58: a guest's comment at Ikeja and a registered shopper's at the other branch.
    const phone = `+234805${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`;
    const shopper = await id(
      `INSERT INTO pii.shoppers (phone_hmac, phone_enc, phone_masked, name)
       VALUES ($1, $2, '+234805 *** 0000', 'Ada Obi') RETURNING id`,
      [h.crypto.lookupKey('phone', phone), h.crypto.encrypt(phone, 'pii.shoppers.phone')],
    );
    await h.sql.query(`UPDATE orders SET shopper_id = $1 WHERE id = $2`, [shopper, shopperOrder]);
    for (const [orderId, branch, score, comment, hour] of [
      [shopperOrder, fx.lk, 2, 'Queue at the exit', 17],
      [ikOrder, fx.ik, 4, 'Quick exit', 18],
    ] as const)
      await h.sql.query(
        `INSERT INTO receipts (order_id, organisation_id, branch_id, receipt_number, exit_token_id,
           exit_valid_until, dispute_evidence, rating, rating_comment, rated_at)
         VALUES ($1, $2, $3, $4, gen_random_uuid(), $5, '{}', $6, $7, $5)`,
        [orderId, fx.org, branch, `R${tag}-${String(hour)}`, at(hour), score, comment],
      );

    // Gap 59: a ticket at each branch.
    for (const [branch, category, minutes] of [
      [fx.lk, 'payment', 30],
      [fx.ik, 'exit', 10],
    ] as const)
      await h.sql.query(
        `INSERT INTO support_tickets (organisation_id, branch_id, ticket_number, category,
           context_snapshot, first_reply_due_at, first_replied_at, client_request_id, created_at)
         VALUES ($1, $2, $3, $4, '{}', $5, $5::timestamptz + make_interval(mins => $6), gen_random_uuid(), $5)`,
        [fx.org, branch, `T-${tag}-${category}`, category, at(12), minutes],
      );

    // Gap 95: a checker signal.
    await h.sql.query(
      `INSERT INTO checker_signals (organisation_id, branch_id, user_id, signal, window_start,
         window_end, metrics, created_at)
       VALUES ($1, $2, $3, 'low_mismatch_rate', $4, $4, '{}', $4)`,
      [fx.org, fx.lk, fx.checker, at(16)],
    );
  });

  const store = async (report: string, headers = ho) =>
    (await h.get(`/v1/store/analytics/${report}?from=${DAY}&to=${DAY}`, headers)).json<
      Report & { insights: { metric: string; change: number; tone: string; text: string }[] }
    >();

  it('store reports: QR signs, stopped carts, categories, missing products, checkers', async () => {
    expect((await store('traffic')).totals.byQrLocation).toEqual([
      { location: null, sessions: 4 },
      { location: 'Door', sessions: 1 },
    ]);
    expect((await store('funnel')).totals).toMatchObject({
      new_visitors: 2,
      returning_visitors: 1,
      abandonReasons: [{ reason: 'timeout', sessions: 1 }],
      abandonedAt: [{ screen: 'cart', sessions: 1 }],
    });
    const sales = await store('sales');
    expect(sales.totals.byCategory).toEqual([
      { categoryId: fx.category, category: 'Groceries', salesKobo: 450_000, items: 3 },
    ]);
    // Gap 60: what stands out against the day before.
    expect(sales.insights).toEqual([
      { metric: 'sales_kobo', change: 3.5, tone: 'good', text: 'Sales up 350% on the day before.' },
      {
        metric: 'avg_basket_kobo',
        change: 0.5,
        tone: 'good',
        text: 'Average basket up 50% on the day before.',
      },
    ]);
    expect((await store('products')).totals).toMatchObject({
      not_found_scans: 2,
      not_included_scans: 1,
      notFound: [{ barcode: '12345678', scans: 2, typed: true }],
      notIncluded: [
        { barcode: '87654321', reason: 'category_off', productName: 'Cigarettes', scans: 1 },
      ],
    });
    expect((await store('exit_loss')).totals).toMatchObject({
      byChecker: [
        expect.objectContaining({
          checkerId: fx.checker,
          checks: 2,
          flagged: 1,
          mismatches: 1,
          mismatchRate: 0.5,
        }),
      ],
      byReason: [{ reason: 'item_not_scanned', mismatches: 1 }],
    });
  });

  it('store reports: failed payments and money back, ratings with comments, tickets', async () => {
    expect((await store('payments')).totals).toMatchObject({
      failed: 2,
      failureReasons: [
        { reason: 'Abandoned', attempts: 1 },
        { reason: 'Declined', attempts: 1 },
      ],
      refunds: 1,
      refunds_kobo: 100_000,
      chargebacks: 1,
      chargebacks_kobo: 50_000,
      chargebacks_lost: 1,
    });
    const shoppers = await store('shoppers');
    expect(shoppers.totals).toMatchObject({
      ratings: 2,
      average_rating: 3,
      byRating: [
        { score: 5, ratings: 0 },
        { score: 4, ratings: 1 },
        { score: 3, ratings: 0 },
        { score: 2, ratings: 1 },
        { score: 1, ratings: 0 },
      ],
    });
    const comments = shoppers.totals.comments as Record<string, unknown>[];
    expect(comments).toEqual([
      expect.objectContaining({ score: 4, comment: 'Quick exit', shopperLabel: 'Guest' }),
      expect.objectContaining({ score: 2, comment: 'Queue at the exit' }),
    ]);
    // No consent to share with this store: the masked number, never the name or the id.
    expect(comments[1]?.shopperLabel).toMatch(/^Shopper · /);
    expect(JSON.stringify(comments)).not.toContain('Ada');
    expect(comments[0]).not.toHaveProperty('shopperId');
    // A manager sees their own branch's comments only.
    expect(
      ((await store('shoppers', manager)).totals.comments as { comment: string }[]).map(
        (c) => c.comment,
      ),
    ).toEqual(['Queue at the exit']);

    const support = (await store('support')).totals;
    expect(support.byCategory).toEqual([
      { category: 'exit', tickets: 1 },
      { category: 'payment', tickets: 1 },
    ]);
    expect(support.byBranch).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ branchId: fx.ik, tickets: 1, medianFirstReplyMin: 10 }),
        expect.objectContaining({ branchId: fx.lk, tickets: 1, medianFirstReplyMin: 30 }),
      ]),
    );
  });

  it('platform reports: retention, network, revenue detail, timings, stores and loss', async () => {
    const platform = async (report: string) => {
      const res = await h.get(`/v1/admin/analytics/${report}?from=${DAY}&to=${DAY}`, admin);
      expect(res.statusCode, report).toBe(200);
      return res.json<Report & { insights: unknown[] }>().totals;
    };
    const growth = await platform('growth');
    expect(growth.active_shoppers).toBeGreaterThanOrEqual(1);
    expect(growth.registered_shoppers).toBeGreaterThanOrEqual(1);
    expect(growth.cohorts).toEqual([
      expect.objectContaining({ week: weekStartOf(DAY), retained: [] }),
    ]);
    expect(
      ((await platform('conversion')).byNetwork as { network: string }[]).map((n) => n.network),
    ).toContain('4g');
    const revenue = await platform('revenue');
    expect(revenue.skipa_cost_kobo).toBeGreaterThanOrEqual(100_000);
    expect(revenue.pilot_sales_kobo).toBeGreaterThanOrEqual(450_000);
    expect(revenue.byChannel).toEqual(
      expect.arrayContaining([expect.objectContaining({ channel: 'card' })]),
    );
    const health = await platform('product_health');
    expect(typeof health.page_load_p75_ms).toBe('number');
    expect(typeof health.scan_p75_ms).toBe('number');
    expect(health.errors_per_100_sessions).not.toBeUndefined();

    const stores = (await platform('store_comparison')).stores as Record<string, unknown>[];
    expect(stores.find((s) => s.organisationId === fx.org)).toEqual({
      organisationId: fx.org,
      name: `Org reports-${tag}`,
      salesKobo: 450_000,
      sessions: 5,
      adoptionPct: null,
      conversionRate: 0.2,
      averageRating: 3,
      mismatchRate: 0.5,
    });
    const loss = await platform('loss');
    expect(
      (loss.checkerAlerts as Record<string, unknown>[]).find((a) => a.organisationId === fx.org),
    ).toMatchObject({ checkerId: fx.checker, signal: 'low_mismatch_rate' });
    expect(
      (loss.byStore as Record<string, unknown>[]).find((s) => s.organisationId === fx.org),
    ).toMatchObject({
      checks: 2,
      flagged: 1,
      randomRate: 0.5,
      mismatchRate: 0.5,
      medianSecondsToExit: 0,
    });
    expect(loss.lossWeekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(loss.categories)).toBe(true);
  });
});
