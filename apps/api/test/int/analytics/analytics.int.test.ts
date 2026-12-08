// Analytics (AD §9, AN-01–11, SD-01, SD-04, SA-02, 13.6): the apps' events are checked against the
// tracking plan and stored once with the standard properties; the store live view and the admin
// overview come from our own tables; partitions are kept ahead; a copy goes to PostHog with no
// personal data and only after PostHog accepted it.
import { randomBytes, randomUUID } from 'node:crypto';

import { CLIENT_EVENTS, CLIENT_EVENT_NAMES } from '@skipa/contracts/events';
import { addWatDays, watDate } from '@skipa/domain/time';
import pino from 'pino';
import { beforeAll, describe, expect, it } from 'vitest';

import type { PosthogClient, PosthogEvent } from '../../../src/integrations/posthog.ts';
import { createAnalyticsJobs } from '../../../src/modules/analytics/jobs.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const fx = { org: '', lk: '', ik: '', device: '', deviceToken: '', session: '', managerId: '' };
let manager: Record<string, string>;
let ho: Record<string, string>;
let admin: Record<string, string>;
const UA =
  'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const event = (name: string, extra: Record<string, unknown> = {}) => ({
  clientEventId: randomUUID(),
  name,
  occurredAt: h.clock.now().toISOString(),
  properties: {},
  ...extra,
});

const shopper = () => ({ 'x-skipa-device': fx.deviceToken, 'user-agent': UA });
const send = (events: unknown[], headers: Record<string, string>) =>
  h.post('/v1/events', { events }, headers);

const stored = (ids: string[]) =>
  h.sql.query<{
    client_event_id: string;
    event_name: string;
    source: string;
    app: string;
    app_version: string;
    platform: string;
    device: string | null;
    browser: string | null;
    device_id: string | null;
    user_id: string | null;
    session_id: string | null;
    organisation_id: string | null;
    branch_id: string | null;
    request_id: string | null;
    properties: Record<string, unknown>;
  }>(`SELECT * FROM analytics.events WHERE client_event_id = ANY($1::uuid[])`, [ids]);

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, `analytics-${tag}`);
  fx.org = f.org;
  fx.lk = f.branch;
  fx.ik = (
    await one<{ id: string }>(
      `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
       VALUES ($1, 'IK', 'Ikeja', '1 Street', 'Ikeja', 'live') RETURNING id`,
      [f.org],
    )
  ).id;
  fx.deviceToken = await h.device();
  fx.device = (
    await one<{ id: string }>(`SELECT id FROM devices ORDER BY created_at DESC LIMIT 1`)
  ).id;
  fx.session = (
    await one<{ id: string }>(
      `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, entry_point, status,
         last_activity_at)
       VALUES ($1, $2, $3, 'store_qr', 'active', now()) RETURNING id`,
      [f.org, f.branch, fx.device],
    )
  ).id;
  fx.managerId = (await f.user('store_manager')).id; // LK
  manager = (await staffSession(h.sql, fx.managerId)).headers;
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  admin = (await staffSession(h.sql, (await f.user('super_admin', 'active', null)).id, 'admin'))
    .headers;
});

describe('event ingest (AN-01–03)', () => {
  it('stores plan events once, with standard properties, and drops what the plan does not allow', async () => {
    const good = event('product_scanned', {
      sessionId: fx.session,
      screen: 'scan',
      networkType: '4g',
      properties: { barcode: '6156000231187', found: true, email: 'a@b.c' },
    });
    const unknown = event('made_up_event');
    const wrongApp = event('dashboard_viewed');
    const future = event('help_opened', {
      occurredAt: new Date(h.clock.now().getTime() + 3_600_000).toISOString(),
    });
    const res = await send([good, unknown, wrongApp, future, good], shopper());
    expect(res.statusCode).toBe(202);

    const rows = (
      await stored([
        good.clientEventId,
        unknown.clientEventId,
        wrongApp.clientEventId,
        future.clientEventId,
      ])
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      event_name: 'product_scanned',
      source: 'client',
      app: 'shopper',
      app_version: '1.0.0',
      platform: 'web',
      device: 'mobile',
      browser: 'chrome',
      device_id: fx.device,
      user_id: null,
      session_id: fx.session,
      organisation_id: fx.org,
      branch_id: fx.lk,
      properties: { barcode: '6156000231187', found: true },
    });
    expect(rows[0]?.request_id).toBeTruthy();

    // A retry of the same batch adds nothing.
    await send([good], shopper());
    expect((await stored([good.clientEventId])).rows).toHaveLength(1);
  });

  it('never trusts a session or branch the caller does not own', async () => {
    const other = await h.device();
    const sessionNotMine = event('checkout_started', { sessionId: fx.session });
    await send([sessionNotMine], { 'x-skipa-device': other });
    expect((await stored([sessionNotMine.clientEventId])).rows[0]).toMatchObject({
      session_id: null,
      organisation_id: null,
      branch_id: null,
    });

    const own = event('dashboard_viewed', { branchId: fx.lk, properties: { screen: 'live' } });
    const notOwn = event('dashboard_viewed', { branchId: fx.ik, properties: { screen: 'live' } });
    expect((await send([own, notOwn], manager)).statusCode).toBe(202);
    const rows = (await stored([own.clientEventId, notOwn.clientEventId])).rows;
    expect(rows.find((r) => r.client_event_id === own.clientEventId)).toMatchObject({
      app: 'store',
      user_id: fx.managerId,
      device_id: null,
      organisation_id: fx.org,
      branch_id: fx.lk,
    });
    expect(rows.find((r) => r.client_event_id === notOwn.clientEventId)?.branch_id).toBeNull();

    expect((await send([event('help_opened')], {})).statusCode).toBe(401);
    expect(
      (await send([event('dashboard_viewed')], { 'x-skipa-client': 'store/1.0.0' })).statusCode,
    ).toBe(401);
    expect(
      (await send([{ ...event('help_opened'), name: 'Bad Name' }], shopper())).statusCode,
    ).toBe(400);
  });

  it('ac-13.6-1: every client event in the plan is accepted from its app with the standard properties', async () => {
    const ids: string[] = [];
    for (const name of CLIENT_EVENT_NAMES) {
      const app = CLIENT_EVENTS[name].apps[0];
      const e = event(name, {
        properties: Object.fromEntries(CLIENT_EVENTS[name].properties.map((p) => [p, 'x'])),
      });
      ids.push(e.clientEventId);
      const byApp: Record<string, Record<string, string>> = {
        shopper: shopper(),
        store: manager,
        admin,
      };
      const headers =
        byApp[app] ?? (await staffSession(h.sql, fx.managerId, 'exit', fx.lk)).headers;
      expect((await send([e], headers)).statusCode).toBe(202);
    }
    const rows = (await stored(ids)).rows;
    expect(rows.map((r) => r.event_name).sort()).toEqual([...CLIENT_EVENT_NAMES].sort());
    for (const r of rows) {
      expect(r.app).toBe(CLIENT_EVENTS[r.event_name as keyof typeof CLIENT_EVENTS].apps[0]);
      expect(r.app_version).toBe('1.0.0');
      expect(r.platform).toBe('web');
      expect(r.device_id ?? r.user_id).toBeTruthy();
    }
  });
});

describe('live view and overview (SD-01, SD-04, SA-02)', () => {
  it('shows today from our own tables, scoped to the branches a person may see', async () => {
    const now = h.clock.now();
    await h.sql.query(
      `INSERT INTO orders (organisation_id, branch_id, device_id, order_number, status, item_count,
         total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
       VALUES ($1, $2, $3, $4, 'paid', 2, 250000, 0, 0, $4, $6),
              ($1, $5, $3, $4 || '-ik', 'paid', 1, 100000, 0, 0, $4 || '-ik', $6)`,
      [fx.org, fx.lk, fx.device, `LIVE-${tag}`, fx.ik, now],
    );
    await h.sql.query(
      `INSERT INTO exit_devices (organisation_id, branch_id, device_id, label, status, last_heartbeat_at)
       VALUES ($1, $2, $3, 'Exit phone 1', 'online', $4)`,
      [fx.org, fx.lk, fx.device, now],
    );
    await h.sql.query(
      `INSERT INTO alerts (scope, organisation_id, branch_id, severity, code, title, body, dedupe_key)
       VALUES ('branch', $1, $2, 'store', 'EXIT-006', 'Mismatch at LK', 'b', $3),
              ('branch', $1, $4, 'store', 'EXIT-006', 'Mismatch at IK', 'b', $5)`,
      [fx.org, fx.lk, `live-lk-${tag}`, fx.ik, `live-ik-${tag}`],
    );

    // Last week, same weekday and earlier in the day: counted for the comparison.
    await h.sql.query(
      `INSERT INTO orders (organisation_id, branch_id, device_id, order_number, status, item_count,
         total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
       VALUES ($1, $2, $3, $4, 'paid', 1, 50000, 0, 0, $4, $5)`,
      [
        fx.org,
        fx.lk,
        fx.device,
        `LIVE-${tag}-lw`,
        new Date(now.getTime() - 7 * 86_400_000 - 60_000),
      ],
    );
    const switches = await h.sql.query<{ id: string; skipa_enabled: boolean }>(
      `SELECT id, skipa_enabled FROM branches WHERE id = ANY($1::uuid[])`,
      [[fx.lk, fx.ik]],
    );
    await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.lk]);
    await h.sql.query(
      `UPDATE branches SET skipa_enabled = false, switched_off_at = $2,
         switched_off_reason = 'POS down' WHERE id = $1`,
      [fx.ik, now],
    );

    const all = await h.get('/v1/store/live', ho);
    expect(all.statusCode).toBe(200);
    const view = all.json<{
      sameDayLastWeek: { salesKobo: number; receipts: number };
      branches: Record<string, unknown>[];
      needsAction: { title: string; branchId: string | null; branchName: string | null }[];
    }>();
    expect(view.sameDayLastWeek).toMatchObject({ salesKobo: 50_000, receipts: 1 });
    // SD-01 gaps 1–2: each branch with its switch and today so far.
    const lk = view.branches.find((b) => b.id === fx.lk);
    const ik = view.branches.find((b) => b.id === fx.ik);
    expect(lk).toMatchObject({
      skipaStatus: 'on',
      switchedOffAt: null,
      salesKobo: 250_000,
      receipts: 1,
      shoppersInStore: 1,
      openAlerts: 1,
    });
    expect(ik).toMatchObject({
      skipaStatus: 'off',
      switchedOffAt: now.toISOString(),
      switchedOffReason: 'POS down',
      salesKobo: 100_000,
    });
    // Gap 4: alerts name their branch.
    const ikAlert = view.needsAction.find((a) => a.title === 'Mismatch at IK');
    expect(ikAlert?.branchId).toBe(fx.ik);
    expect(ikAlert?.branchName).toBe(ik?.name);
    const ikAlerts = (await h.get(`/v1/store/alerts?branchId=${fx.ik}`, ho)).json<{
      data: { title: string }[];
    }>();
    expect(ikAlerts.data.map((a) => a.title)).toContain('Mismatch at IK');
    expect(ikAlerts.data.map((a) => a.title)).not.toContain('Mismatch at LK');
    expect((await h.get(`/v1/store/alerts?branchId=${fx.ik}`, manager)).statusCode).toBe(403);
    for (const b of switches.rows)
      await h.sql.query(
        `UPDATE branches SET skipa_enabled = $2, switched_off_at = NULL,
           switched_off_reason = NULL WHERE id = $1`,
        [b.id, b.skipa_enabled],
      );
    expect(all.json()).toMatchObject({
      today: { salesKobo: 350_000, receipts: 2, shoppers: 1, exitChecks: 0, mismatches: 0 },
      shoppersInStore: 1,
      paymentsConfirming: 0,
      exitDevices: [{ label: 'Exit phone 1', status: 'online' }],
    });

    const mine = (await h.get('/v1/store/live', manager)).json<{
      today: { salesKobo: number };
      needsAction: { title: string }[];
      branches: { id: string }[];
    }>();
    expect(mine.today.salesKobo).toBe(250_000);
    expect(mine.branches.map((b) => b.id)).toEqual([fx.lk]);
    expect(mine.needsAction.map((a) => a.title)).toEqual(['Mismatch at LK']);
    expect((await h.get(`/v1/store/live?branchId=${fx.ik}`, manager)).statusCode).toBe(403);
    expect(
      (await h.get(`/v1/store/live?branchId=${fx.ik}`, ho)).json<{ today: { receipts: number } }>()
        .today.receipts,
    ).toBe(1);

    h.clock.advance(60_000);
    const later = (await h.get('/v1/store/live', ho)).json<{ exitDevices: { status: string }[] }>();
    expect(later.exitDevices[0]?.status).toBe('offline');
    h.clock.advance(-60_000);

    const overview = await h.get('/v1/admin/overview', admin);
    expect(overview.statusCode).toBe(200);
    expect(overview.json()).not.toHaveProperty('branches');
    expect(overview.json<{ today: { receipts: number } }>().today.receipts).toBeGreaterThanOrEqual(
      2,
    );
    // Gaps 74–76: the error rate, each store's row and the platform switch.
    const body = overview.json<{
      errorRatePct: number | null;
      errorRateAlertPct: number;
      organisations: { id: string; salesTodayKobo: number; branchesLive: number }[];
      platform: { on: boolean };
    }>();
    expect(body.errorRateAlertPct).toBe(2);
    expect(body.errorRatePct === null || typeof body.errorRatePct === 'number').toBe(true);
    expect(body.organisations.find((o) => o.id === fx.org)).toMatchObject({
      salesTodayKobo: expect.any(Number) as number,
      branchesLive: expect.any(Number) as number,
      shoppersInStore: expect.any(Number) as number,
    });
    expect(typeof body.platform.on).toBe('boolean');
    expect((await h.get('/v1/admin/overview', ho)).statusCode).toBe(403);
  });

  it('lists who is in the store now and the day’s activity, scoped and labelled (gaps 5, 6)', async () => {
    const now = h.clock.now();
    const shopperId = (
      await one<{ id: string }>(
        `INSERT INTO pii.shoppers (phone_hmac, phone_enc, phone_masked, name)
         VALUES ($1, $2, '+234 803 *** 4417', 'Ngozi Adeyemi') RETURNING id`,
        [randomBytes(32), randomBytes(48)],
      )
    ).id;
    const paying = (
      await one<{ id: string }>(
        `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, shopper_id,
           entry_point, status, cart_item_count, cart_value_kobo, started_at, last_activity_at)
         VALUES ($1, $2, $3, $4, 'store_qr', 'checkout', 3, 450000, $5, $5) RETURNING id`,
        [fx.org, fx.ik, fx.device, shopperId, now],
      )
    ).id;
    // Gone quiet for over 30 minutes: not in the store any more.
    await h.sql.query(
      `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, entry_point, status,
         started_at, last_activity_at)
       VALUES ($1, $2, $3, 'store_qr', 'active', $4, $4)`,
      [fx.org, fx.ik, fx.device, new Date(now.getTime() - 40 * 60_000)],
    );
    const order = (
      await one<{ id: string }>(`SELECT id FROM orders WHERE order_number = $1`, [`LIVE-${tag}`])
    ).id;
    await h.sql.query(
      `INSERT INTO exit_checks (organisation_id, branch_id, order_id, checker_user_id,
         lookup_method, lookup_value_masked, decision, result, completed_at)
       VALUES ($1, $2, $3, $4, 'qr', '…0001', 'clear', 'match', $5)`,
      [fx.org, fx.lk, order, fx.managerId, now],
    );

    type Shoppers = {
      total: number;
      data: { sessionId: string; branchId: string; shopperLabel: string }[];
    };
    const all = await h.get('/v1/store/live/shoppers', ho);
    expect(all.statusCode).toBe(200);
    const rows = all.json<Shoppers>();
    expect(rows.data.find((r) => r.sessionId === paying)).toMatchObject({
      branchName: 'Ikeja',
      shopperLabel: 'Shopper · 803 *** 4417',
      state: 'paying',
      itemCount: 3,
      cartValueKobo: 450_000,
    });
    expect(rows.total).toBe(rows.data.length);
    expect(rows.data.filter((r) => r.branchId === fx.ik)).toHaveLength(1);
    const mine = (await h.get('/v1/store/live/shoppers', manager)).json<Shoppers>();
    expect(mine.data.every((r) => r.branchId === fx.lk)).toBe(true);
    expect((await h.get(`/v1/store/live/shoppers?branchId=${fx.ik}`, manager)).statusCode).toBe(
      403,
    );

    type Feed = {
      data: {
        id: string;
        kind: string;
        branchId: string;
        shopperLabel: string;
        amountKobo: number | null;
        reference: string | null;
        detail: string | null;
      }[];
    };
    const feed = await h.get('/v1/store/live/activity', ho);
    expect(feed.statusCode).toBe(200);
    const items = feed.json<Feed>().data;
    expect(items.find((i) => i.id === paying)).toMatchObject({
      kind: 'check_in',
      shopperLabel: 'Shopper · 803 *** 4417',
      detail: 'store_qr',
    });
    expect(items.find((i) => i.id === order)).toMatchObject({
      kind: 'paid',
      shopperLabel: 'Guest',
      amountKobo: 250_000,
      reference: `LIVE-${tag}`,
    });
    expect(items.find((i) => i.kind === 'exit_check')).toMatchObject({
      reference: `LIVE-${tag}`,
      detail: 'match',
    });
    const times = items.map((i) => (i as unknown as { at: string }).at);
    expect([...times].sort().reverse()).toEqual(times);
    const lkOnly = (await h.get('/v1/store/live/activity', manager)).json<Feed>().data;
    expect(lkOnly.some((i) => i.id === order)).toBe(true);
    expect(lkOnly.every((i) => i.branchId === fx.lk)).toBe(true);
    for (const since of [
      '2020-01-01T00:00:00Z',
      'yesterday',
      new Date(now.getTime() + 60_000).toISOString(),
    ]) {
      expect((await h.get(`/v1/store/live/activity?since=${since}`, ho)).statusCode).toBe(400);
    }
  });
});

describe('partitions and PostHog (AD §9.2, AN-07, AN-11)', () => {
  it('keeps three months of partitions ahead', async () => {
    const jobs = createAnalyticsJobs({
      db: h.db,
      logger: pino({ level: 'silent' }),
      monthlyCap: 0,
    });
    await jobs['analytics.partitions_maintain']();
    let month = `${watDate(h.clock.now()).slice(0, 7)}-01`;
    for (let i = 0; i <= 3; i += 1) {
      const name = `analytics.events_${month.slice(0, 7).replace('-', '_')}`;
      expect((await one<{ r: string | null }>(`SELECT to_regclass($1)::text AS r`, [name])).r).toBe(
        name,
      );
      month = `${addWatDays(month as never, 32).slice(0, 7)}-01`;
    }
  });

  it('forwards new events with no personal data, and only moves on once PostHog took them', async () => {
    const sent: PosthogEvent[][] = [];
    let fail = false;
    const posthog: PosthogClient = {
      capture: (batch) => {
        if (fail) return Promise.reject(new Error('posthog: HTTP 503'));
        sent.push(batch);
        return Promise.resolve();
      },
    };
    const jobs = createAnalyticsJobs({
      db: h.db,
      logger: pino({ level: 'silent' }),
      posthog,
      monthlyCap: 0,
      now: h.clock.now,
    });
    await h.sql.query(`DELETE FROM analytics.forward_state`);
    await jobs['analytics.forward_posthog'](); // starts the cursor now: history is not back-filled
    h.clock.advance(1_000);

    const e = event('skipa_home_viewed', { properties: { tab: 'stores' } });
    await send([e], shopper());
    fail = true;
    await expect(jobs['analytics.forward_posthog']()).rejects.toThrow('503');
    fail = false;
    await jobs['analytics.forward_posthog']();
    const mine = sent
      .flat()
      .filter((s) => s.event === 'skipa_home_viewed' && s.distinctId === fx.device);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.properties).toMatchObject({ tab: 'stores', app: 'shopper', device: 'mobile' });
    expect(JSON.stringify(mine[0])).not.toMatch(/@|\+234/);
    const before = sent.flat().length;
    await jobs['analytics.forward_posthog']();
    expect(sent.flat().length).toBe(before);
  });
});
