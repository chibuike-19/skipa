// Tenancy: branch settings (CS-06), switch off/on (SD-03), QR codes and signs (SH-01, SD-08),
// public store page with default branding (BR-07), branch scope (RB-01, DM-04).
import { randomUUID } from 'node:crypto';

import { contrastReport, deriveSlots } from '@skipa/domain/contrast';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
let ho: Record<string, string>;
let manager: Record<string, string>;
let otherBranch: string;

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, 'Tenant');
  const { rows } = await h.sql.query<{ id: string }>(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status, skipa_enabled)
     VALUES ($1, 'IK', 'Ikeja', '2 Isaac John', 'Ikeja', 'live', true) RETURNING id`,
    [fx.org],
  );
  otherBranch = rows[0]?.id ?? '';
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  ho = (await staffSession(h.sql, (await fx.user('head_office_admin')).id)).headers;
  manager = (await staffSession(h.sql, (await fx.user('store_manager')).id)).headers;
});

const settingsUrl = (branch = fx.branch) => `/v1/store/branches/${branch}/settings`;
const patchSettings = (headers: Record<string, string>, body: object, branch = fx.branch) =>
  h.app.inject({ method: 'PATCH', url: settingsUrl(branch), headers, payload: body });
const key = () => ({ 'idempotency-key': randomUUID() });

describe('branch settings (CS-06, EX-11, PY-11)', () => {
  it('ac-CS-06: reads the defaults as settings, not code', async () => {
    const res = await h.get(settingsUrl(), manager);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      cartMaxValueKobo: 15_000_000,
      cartMaxItems: 30,
      priceThresholdKobo: 2_500_000,
      randomCheckRatePct: 5,
      weightToleranceBps: 300,
      exitWindowMinutes: 30,
      sessionTimeoutMinutes: 60,
      refundHeadOfficeThresholdKobo: 2_000_000,
      channelCardEnabled: true,
      channelTransferEnabled: true,
      channelUssdEnabled: true,
    });
  });

  it('6.6 AC: a random check rate below 1% (or between the allowed steps) cannot be saved', async () => {
    for (const rate of [0, 0.5, 3, 25]) {
      const res = await patchSettings(ho, {
        settings: { randomCheckRatePct: rate },
        reason: 'Trying a rate that is not allowed',
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('head office changes settings; the change is logged with before, after and reason', async () => {
    const res = await patchSettings(ho, {
      settings: {
        cartMaxItems: 40,
        randomCheckRatePct: 10,
        channelUssdEnabled: false,
        cartMaxValueKobo: 15_000_000,
      },
      reason: 'Pilot review week 2',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      cartMaxItems: 40,
      randomCheckRatePct: 10,
      channelUssdEnabled: false,
    });
    const audit = await h.sql.query(
      `SELECT action, before, after, reason FROM audit.audit_log
       WHERE target_id = $1 AND action = 'settings.update' ORDER BY occurred_at DESC LIMIT 1`,
      [fx.branch],
    );
    // The unchanged cart value is not in the log.
    expect(audit.rows).toEqual([
      {
        action: 'settings.update',
        before: { cartMaxItems: 30, randomCheckRatePct: 5, channelUssdEnabled: true },
        after: { cartMaxItems: 40, randomCheckRatePct: 10, channelUssdEnabled: false },
        reason: 'Pilot review week 2',
      },
    ]);
    const event = await h.sql.query(
      `SELECT properties FROM analytics.events WHERE event_name = 'random_check_rate_changed'
       AND branch_id = $1`,
      [fx.branch],
    );
    expect(event.rows).toEqual([{ properties: { old_rate: 5, new_rate: 10 } }]);
    expect((await h.get(settingsUrl(), manager)).json()).toMatchObject({ randomCheckRatePct: 10 });
  });

  it('ac-EX-11: a random check rate below 1% (or not 1/2/5/10/15/20) cannot be saved', async () => {
    for (const rate of [0, 3, 50]) {
      const res = await patchSettings(ho, {
        settings: { randomCheckRatePct: rate },
        reason: 'test rate',
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('refuses values out of range, and switching every payment channel off', async () => {
    const range = await patchSettings(ho, {
      settings: { weightToleranceBps: 10 },
      reason: 'too tight',
    });
    expect(range.json()).toMatchObject({
      error: {
        code: 'SYS-400',
        details: {
          problems: [{ field: 'weightToleranceBps', reason: 'out_of_range', min: 50, max: 2000 }],
        },
      },
    });
    const none = await patchSettings(ho, {
      settings: {
        channelCardEnabled: false,
        channelTransferEnabled: false,
        channelUssdEnabled: false,
      },
      reason: 'no payments',
    });
    expect(none.json()).toMatchObject({
      error: { details: { problems: [{ field: 'channels' }] } },
    });
  });

  it('PY-11: each payment channel’s success rate and share over 7 days', async () => {
    const { rows } = await h.sql.query<{ id: string }>(
      `INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`,
    );
    const device = rows[0]?.id ?? '';
    const attempts: [string, string][] = [
      ['card', 'success'],
      ['card', 'success'],
      ['card', 'failed'],
      ['bank_transfer', 'success'],
      ['bank_transfer', 'abandoned'],
      ['ussd', 'pending'],
    ];
    for (const [i, [channel, status]] of attempts.entries()) {
      const ref = `PC-${randomUUID()}`;
      const order = await h.sql.query<{ id: string }>(
        `INSERT INTO orders (organisation_id, branch_id, device_id, order_number, status, item_count,
           total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key)
         VALUES ($1, $2, $3, $4, 'pending', 1, 10000, 0, 0, $4) RETURNING id`,
        [fx.org, fx.branch, device, ref],
      );
      await h.sql.query(
        `INSERT INTO payment_attempts (order_id, organisation_id, reference, idempotency_key,
           channel_requested, amount_kobo, subaccount_code, transaction_charge_kobo, status)
         VALUES ($1, $2, $3, $3, $4, 10000, 'ACCT_x', 0, $5)`,
        [order.rows[0]?.id, fx.org, `${ref}-${String(i)}`, channel, status],
      );
    }
    const res = await h.get(`/v1/store/branches/${fx.branch}/payment-channels`, manager);
    expect(res.statusCode).toBe(200);
    expect(res.json<{ channels: unknown[] }>().channels).toEqual([
      { channel: 'card', attempts: 3, successPct: 67, sharePct: 67 },
      { channel: 'bank_transfer', attempts: 2, successPct: 50, sharePct: 33 },
      { channel: 'ussd', attempts: 0, successPct: null, sharePct: 0 },
    ]);
  });

  it('managers can read but not change settings (AD §6.3)', async () => {
    const res = await patchSettings(manager, {
      settings: { cartMaxItems: 50 },
      reason: 'busy day',
    });
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('requires a reason', async () => {
    const res = await patchSettings(ho, { settings: { cartMaxItems: 31 }, reason: '   ' });
    expect(res.statusCode).toBe(400);
  });
});

describe('switch off and on (SD-03)', () => {
  it('a manager switches their branch off and on; the store page follows', async () => {
    const off = await h.post(
      `/v1/store/branches/${fx.branch}/switch-off`,
      { reason: 'Power cut at the tills' },
      { ...manager, ...key() },
    );
    expect(off.statusCode).toBe(200);
    expect(off.json()).toMatchObject({ branchId: fx.branch, skipaStatus: 'off' });
    const { rows } = await h.sql.query(
      `SELECT skipa_enabled, switched_off_reason FROM branches WHERE id = $1`,
      [fx.branch],
    );
    expect(rows).toEqual([{ skipa_enabled: false, switched_off_reason: 'Power cut at the tills' }]);
    const on = await h.post(
      `/v1/store/branches/${fx.branch}/switch-on`,
      { reason: 'Power back' },
      { ...manager, ...key() },
    );
    expect(on.json()).toMatchObject({ skipaStatus: 'on' });
    const audit = await h.sql.query(
      `SELECT action, reason FROM audit.audit_log WHERE target_id = $1 AND action LIKE 'branch.switch%'
       ORDER BY occurred_at`,
      [fx.branch],
    );
    expect(audit.rows).toEqual([
      { action: 'branch.switch_off', reason: 'Power cut at the tills' },
      { action: 'branch.switch_on', reason: 'Power back' },
    ]);
    const events = await h.sql.query(
      `SELECT event_name, properties FROM analytics.events
       WHERE branch_id = $1 AND event_name LIKE 'branch_switched%' ORDER BY occurred_at`,
      [fx.branch],
    );
    expect(events.rows).toEqual([
      { event_name: 'branch_switched_off', properties: { by_role: 'store_manager' } },
      { event_name: 'branch_switched_on', properties: { by_role: 'store_manager' } },
    ]);

    // SD-03: the switch-off cards show the latest switch and the random check figures.
    const live = (await h.get('/v1/store/live', ho)).json<{
      branches: { id: string; lastSwitch: unknown; randomChecks7d: unknown }[];
    }>();
    const card = live.branches.find((b) => b.id === fx.branch);
    expect(card?.lastSwitch).toMatchObject({ reason: 'Power cut at the tills' });
    const last = card?.lastSwitch as { offAt: string; onAt: string | null; byName: string | null };
    expect(last.onAt).not.toBeNull();
    expect(Date.parse(last.onAt ?? '')).toBeGreaterThanOrEqual(Date.parse(last.offAt));
    expect(typeof last.byName).toBe('string');
    expect(card?.randomChecks7d).toEqual({ checked: 0, baskets: 0 });
    expect(live.branches.find((b) => b.id === otherBranch)?.lastSwitch).toBeNull();
  });

  it('needs an Idempotency-Key and a reason', async () => {
    const noKey = await h.post(
      `/v1/store/branches/${fx.branch}/switch-off`,
      { reason: 'x y z' },
      manager,
    );
    expect(noKey.statusCode).toBe(400);
    const noReason = await h.post(
      `/v1/store/branches/${fx.branch}/switch-off`,
      { reason: '' },
      { ...manager, ...key() },
    );
    expect(noReason.statusCode).toBe(400);
  });

  it('a manager cannot switch a branch they do not run', async () => {
    const res = await h.post(
      `/v1/store/branches/${otherBranch}/switch-off`,
      { reason: 'not mine' },
      { ...manager, ...key() },
    );
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('the store page uses Skipa branding until the store publishes its own (BR-07)', async () => {
    const page = await h.modules.tenancy.publicPage(fx.branch);
    const { rows } = await h.sql.query<{ name: string }>(
      'SELECT name FROM organisations WHERE id = $1',
      [fx.org],
    );
    // Skipa's colours, the store's own name.
    expect(page.brand).toMatchObject({
      displayName: rows[0]?.name,
      primary: '#23336B',
      accent: '#E8A317',
    });
    // A complete version, as the branding module writes it: the admin branding list (another
    // test file, sharing this database in CI) serves every published one.
    const slots = deriveSlots('#7A1F4A', '#F2B705');
    await h.sql.query(
      `INSERT INTO branding_versions (organisation_id, version, status, display_name, primary_color,
         accent_color, derived_tokens, contrast_report, logo_square_key, welcome_message)
       VALUES ($1, 1, 'published', 'Tenant Mart', '#7A1F4A', '#F2B705', $2, $3,
         'brand/tenant/logo-1a2b.webp', 'Welcome!')`,
      [fx.org, JSON.stringify(slots), JSON.stringify(contrastReport(slots))],
    );
    const branded = await h.modules.tenancy.publicPage(fx.branch);
    expect(branded.brand).toMatchObject({
      displayName: 'Tenant Mart',
      primary: '#7A1F4A',
      accent: '#F2B705',
      onAccent: slots.onAccent,
      logoSquareUrl: 'https://assets.skipa.test/brand/tenant/logo-1a2b.webp',
      welcomeMessage: 'Welcome!',
    });
  });
});

describe('QR codes and signs (SH-01, SD-08)', () => {
  it('adds entrance codes with predictable names and counts scans over 7 days', async () => {
    const first = await h.post(
      `/v1/store/branches/${fx.branch}/qr-codes`,
      { locationLabel: 'Main entrance' },
      manager,
    );
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ code: 'QR-LK-ENT-01', active: true, scans7d: 0 });
    const second = await h.post(
      `/v1/store/branches/${fx.branch}/qr-codes`,
      { locationLabel: 'Side entrance' },
      manager,
    );
    expect(second.json()).toMatchObject({ code: 'QR-LK-ENT-02' });

    const device = await h.sql.query<{ id: string }>(
      `INSERT INTO devices (platform, app_version) VALUES ('web', 'x') RETURNING id`,
    );
    await h.sql.query(
      `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, qr_code_id, entry_point, started_at)
       VALUES ($1, $2, $3, $4, 'store_qr', now()), ($1, $2, $3, $4, 'store_qr', now() - interval '8 days')`,
      [fx.org, fx.branch, device.rows[0]?.id, first.json<{ id: string }>().id],
    );
    const list = await h.get(`/v1/store/branches/${fx.branch}/qr-codes`, manager);
    expect(list.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'QR-LK-ENT-01', scans7d: 1 })]),
    );
  });

  it('prints an A4 PDF sign and counts it', async () => {
    const created = await h.post(
      `/v1/store/branches/${fx.branch}/qr-codes`,
      { locationLabel: 'Car park' },
      ho,
    );
    const { id, code } = created.json<{ id: string; code: string }>();
    const res = await h.get(`/v1/store/qr-codes/${id}/sign.pdf`, manager);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${code}.pdf"`);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const { rows } = await h.sql.query(`SELECT signs_printed FROM qr_codes WHERE id = $1`, [id]);
    expect(rows).toEqual([{ signs_printed: 1 }]);
  });

  it('gives what the sign shows for a preview, without counting a print (gap 37)', async () => {
    const created = await h.post(
      `/v1/store/branches/${fx.branch}/qr-codes`,
      { locationLabel: 'Side door' },
      ho,
    );
    const { id, code } = created.json<{ id: string; code: string }>();
    const res = await h.get(`/v1/store/qr-codes/${id}/sign`, manager);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      url: `https://shop.skipa.test/q/${code}`,
      code,
      locationLabel: 'Side door',
      heading: 'Scan to shop with your phone',
      footer: 'Powered by Skipa',
    });
    expect(res.json<{ primary: string }>().primary).toMatch(/^#[0-9A-Fa-f]{6}$/);
    const { rows } = await h.sql.query(`SELECT signs_printed FROM qr_codes WHERE id = $1`, [id]);
    expect(rows).toEqual([{ signs_printed: 0 }]);
    expect(
      (await h.get('/v1/store/qr-codes/00000000-0000-4000-8000-000000000000/sign', manager))
        .statusCode,
    ).toBe(404);
  });

  it('encodes the shopper app link', () => {
    expect(h.modules.tenancy.qrUrl('QR-LK-ENT-01')).toBe('https://shop.skipa.test/q/QR-LK-ENT-01');
  });
});

describe('scope and isolation (RB-01, DM-04)', () => {
  it('another organisation cannot read or change this branch', async () => {
    const rival = await staffFixture(h.sql, 'Rival');
    const rivalHo = (await staffSession(h.sql, (await rival.user('head_office_admin')).id)).headers;
    expect((await h.get(settingsUrl(), rivalHo)).json()).toMatchObject({
      error: { code: 'AUTH-005' },
    });
    const change = await patchSettings(rivalHo, {
      settings: { cartMaxItems: 1 },
      reason: 'sabotage',
    });
    expect(change.json()).toMatchObject({ error: { code: 'AUTH-005' } });
    const qrs = await h.get(`/v1/store/branches/${fx.branch}/qr-codes`, rivalHo);
    expect(qrs.json()).toMatchObject({ error: { code: 'AUTH-005' } });
    const channels = await h.get(`/v1/store/branches/${fx.branch}/payment-channels`, rivalHo);
    expect(channels.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('exit checkers and shoppers cannot use these routes', async () => {
    const checker = await fx.user('exit_checker');
    const exit = await staffSession(h.sql, checker.id, 'exit', fx.branch);
    expect((await h.get(settingsUrl(), exit.headers)).json()).toMatchObject({
      error: { code: 'AUTH-005' },
    });
    expect((await h.get(settingsUrl())).statusCode).toBe(401);
  });
});
