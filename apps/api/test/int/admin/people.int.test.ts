// The super admin and people (RB-05, RB-07, SA-03, SA-05, SA-07, 11.1): shoppers are masked unless
// a reasoned 30-minute grant covers them; suspension signs a shopper out; "view as store" is a
// read-only head office session logged in the store's audit log; stores see when Skipa staff looked
// at their data; branch and platform switches need a reason and a typed confirmation.
import { createHash, randomBytes } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
let admin: Record<string, string>;
let otherAdmin: Record<string, string>;
let agent: Record<string, string>;
let ho: Record<string, string>;
let manager: Record<string, string>;
const fx = { org: '', branch: '', shopper: '' };
const PHONE = `+234803${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const adminUser = async (role: string) =>
  (
    await one<{ id: string }>(
      `INSERT INTO users (organisation_id, email, name, role, status)
       VALUES (NULL, $1, $2, $3, 'active') RETURNING id`,
      [`${role}.${tag}.${randomBytes(2).toString('hex')}@skipa.test`, `Ola ${role}`, role],
    )
  ).id;

type Shopper = {
  id: string;
  name: string;
  phone: string | null;
  phoneMasked: string;
  status: string;
};

beforeAll(async () => {
  h = await identityHarness();
  admin = (await staffSession(h.sql, await adminUser('super_admin'), 'admin')).headers;
  otherAdmin = (await staffSession(h.sql, await adminUser('super_admin'), 'admin')).headers;
  agent = (await staffSession(h.sql, await adminUser('support_agent'), 'admin')).headers;
  const f = await staffFixture(h.sql, `people-${tag}`);
  fx.org = f.org;
  fx.branch = f.branch;
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  manager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;
  fx.shopper = (
    await one<{ id: string }>(
      `INSERT INTO pii.shoppers (phone_hmac, phone_enc, phone_masked, name)
       VALUES ($1, $2, $3, 'Chidi Okafor') RETURNING id`,
      [
        h.crypto.lookupKey('phone', PHONE),
        h.crypto.encrypt(PHONE, 'pii.shoppers.phone'),
        `${PHONE.slice(0, 7)} *** ${PHONE.slice(-4)}`,
      ],
    )
  ).id;
  const device = (
    await one<{ id: string }>(
      `INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`,
    )
  ).id;
  const order = (
    await one<{ id: string }>(
      `INSERT INTO orders (organisation_id, branch_id, device_id, shopper_id, order_number, status,
         item_count, total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
       VALUES ($1, $2, $3, $4, $5, 'paid', 1, 10000, 0, 0, $5, now()) RETURNING id`,
      [fx.org, fx.branch, device, fx.shopper, `PPL-${tag}`],
    )
  ).id;
  await h.sql.query(
    `INSERT INTO receipts (order_id, organisation_id, branch_id, receipt_number, exit_token_id,
       exit_valid_until, dispute_evidence)
     VALUES ($1, $2, $3, $4, gen_random_uuid(), now() + interval '1 hour', '{}')`,
    [order, fx.org, fx.branch, `RC-PPL-${tag}`],
  );
});

afterAll(async () => {
  // Other test files need Skipa on.
  await h.sql.query(`DELETE FROM platform_settings WHERE key = 'platformSwitch'`);
});

describe('shoppers and the reason gate (RB-05)', () => {
  it('lists masked; a grant for one shopper unmasks it for the admin who asked', async () => {
    const byPhone = await h.get(`/v1/admin/shoppers?phone=0${PHONE.slice(4)}`, agent);
    expect(byPhone.statusCode).toBe(200);
    const [masked] = byPhone.json<{ data: Shopper[] }>().data;
    expect(masked).toMatchObject({
      id: fx.shopper,
      name: 'C.',
      phone: null,
      receipts: 1,
      status: 'active',
    });
    const byReceipt = await h.get(`/v1/admin/shoppers?receiptNumber=RC-PPL-${tag}`, agent);
    expect(byReceipt.json<{ data: Shopper[] }>().data.map((s) => s.id)).toEqual([fx.shopper]);

    const ask = (body: unknown, headers = admin) =>
      h.post('/v1/admin/personal-data-access', body, headers);
    expect(
      (await ask({ subjectType: 'shopper', subjectId: fx.shopper, reason: 'short' })).statusCode,
    ).toBe(400);
    expect(
      (
        await ask(
          {
            subjectType: 'shopper',
            subjectId: fx.shopper,
            reason: 'Ticket T-LK-00231 needs the phone',
          },
          agent,
        )
      ).statusCode,
    ).toBe(403);
    const grant = await ask({
      subjectType: 'shopper',
      subjectId: fx.shopper,
      reason: 'Ticket T-LK-00231 needs the phone',
    });
    expect(grant.statusCode).toBe(201);
    const { grantToken } = grant.json<{ grantToken: string }>();

    const unmasked = (
      await h.get(`/v1/admin/shoppers/${fx.shopper}`, {
        ...admin,
        'x-skipa-access-grant': grantToken,
      })
    ).json<Shopper>();
    expect(unmasked).toMatchObject({ name: 'Chidi Okafor', phone: PHONE });
    // Gap 84: the figures always; the stores and their consents, and the orders, with the grant.
    expect(unmasked).toMatchObject({
      totalSpentKobo: 10_000,
      openRefunds: 0,
      devices: 1,
      lastVisitAt: null,
      privacyNoticeVersion: null,
      stores: [
        expect.objectContaining({
          organisationId: fx.org,
          visits: 1,
          spentKobo: 10_000,
          stars: 0,
          sharesProfile: false,
        }) as unknown,
      ],
    });
    const plain = (await h.get(`/v1/admin/shoppers/${fx.shopper}`, admin)).json<Shopper>();
    expect(plain).toMatchObject({ totalSpentKobo: 10_000, stores: null });
    const ordersUrl = `/v1/admin/shoppers/${fx.shopper}/orders`;
    expect((await h.get(ordersUrl, admin)).statusCode).toBe(403);
    const orders = await h.get(ordersUrl, { ...admin, 'x-skipa-access-grant': grantToken });
    expect(orders.statusCode).toBe(200);
    expect(orders.json()).toEqual({
      data: [
        expect.objectContaining({
          receiptNumber: `RC-PPL-${tag}`,
          totalKobo: 10_000,
          status: 'paid',
        }) as unknown,
      ],
      nextCursor: null,
    });
    // The grant is this admin's only, and only for this shopper.
    expect(
      (
        await h.get(`/v1/admin/shoppers/${fx.shopper}`, {
          ...otherAdmin,
          'x-skipa-access-grant': grantToken,
        })
      ).json<Shopper>().phone,
    ).toBeNull();
    h.clock.advance(31 * 60_000);
    await h.sql.query(`UPDATE sessions SET last_seen_at = $1`, [h.clock.now()]);
    expect(
      (
        await h.get(`/v1/admin/shoppers/${fx.shopper}`, {
          ...admin,
          'x-skipa-access-grant': grantToken,
        })
      ).json<Shopper>().phone,
    ).toBeNull();
    h.clock.advance(-31 * 60_000);
    await h.sql.query(`UPDATE sessions SET last_seen_at = $1`, [h.clock.now()]);
  });

  it('suspends a shopper with a reason and signs them out', async () => {
    const token = randomBytes(32).toString('base64url');
    await h.sql.query(
      `INSERT INTO sessions (token_hash, subject_type, subject_id, surface, idle_timeout_seconds,
         absolute_expires_at) VALUES ($1, 'shopper', $2, 'shopper', 3600, now() + interval '1 day')`,
      [createHash('sha256').update(token).digest(), fx.shopper],
    );
    const suspend = (body: unknown, headers = admin) =>
      h.post(`/v1/admin/shoppers/${fx.shopper}/suspend`, body, headers);
    expect((await suspend({ reason: 'Card fraud reported by Paystack' }, agent)).statusCode).toBe(
      403,
    );
    expect((await suspend({ reason: 'Card fraud reported by Paystack' })).statusCode).toBe(204);
    expect((await suspend({ reason: 'Card fraud reported by Paystack' })).statusCode).toBe(409);
    const session = await one<{ revoked_reason: string | null }>(
      `SELECT revoked_reason FROM sessions WHERE subject_id = $1`,
      [fx.shopper],
    );
    expect(session.revoked_reason).toBe('shopper_suspended');
    const audit = (await h.get('/v1/admin/audit-log?action=shopper.suspend', agent)).json<{
      data: { targetId: string; reason: string; actorName: string }[];
    }>();
    expect(audit.data.find((a) => a.targetId === fx.shopper)).toMatchObject({
      reason: 'Card fraud reported by Paystack',
      actorName: 'Ola super_admin',
    });
  });
});

describe('view as store (SA-03) and the store’s access log (RB-07)', () => {
  it('gives a read-only head office session, logged where the store can see it', async () => {
    const start = (body: unknown, headers = admin) => h.post('/v1/admin/view-as', body, headers);
    expect(
      (await start({ organisationId: fx.org, reason: 'Store reports a wrong total' }, manager))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await start({
          organisationId: '00000000-0000-4000-8000-000000000000',
          reason: 'Store reports a wrong total',
        })
      ).statusCode,
    ).toBe(409);
    const res = await start({ organisationId: fx.org, reason: 'Store reports a wrong total' });
    expect(res.statusCode).toBe(201);
    const { token } = res.json<{ token: string }>();
    const viewing = { authorization: `Bearer ${token}`, 'x-skipa-client': 'store/1.0.0' };

    expect((await h.get('/v1/store/live', viewing)).statusCode).toBe(200);
    const me = (await h.get('/v1/auth/session', viewing)).json<{ role: string }>();
    expect(me.role).toBe('head_office_admin');
    const write = await h.post(
      `/v1/store/alerts/00000000-0000-4000-8000-000000000000/acknowledge`,
      {},
      viewing,
    );
    expect(write.statusCode).toBe(403);
    expect(write.json<{ error: { code: string } }>().error.code).toBe('AUTH-008');

    const log = (await h.get('/v1/store/audit-log?action=admin.view_as', ho)).json<{
      data: { action: string; reason: string }[];
    }>();
    expect(log.data[0]).toMatchObject({
      action: 'admin.view_as',
      reason: 'Store reports a wrong total',
    });
    expect((await h.get('/v1/store/audit-log', manager)).statusCode).toBe(403);

    await h.post(
      '/v1/admin/personal-data-access',
      {
        subjectType: 'organisation_shoppers',
        organisationId: fx.org,
        reason: 'Checking a refund dispute',
      },
      admin,
    );
    const access = (await h.get('/v1/store/admin-access-log', ho)).json<{
      data: {
        subjectType: string;
        subjectLabel: string | null;
        reason: string;
        adminName: string;
      }[];
    }>();
    expect(access.data.map((a) => [a.subjectType, a.subjectLabel, a.reason])).toEqual([
      ['organisation_shoppers', 'All shoppers', 'Checking a refund dispute'],
      ['view_as', null, 'Store reports a wrong total'],
    ]);
  });
});

describe('switches (SA-05)', () => {
  it('a branch goes off and on with a reason and the typed confirmation', async () => {
    await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
    const sw = (body: unknown) => h.post(`/v1/admin/branches/${fx.branch}/switch`, body, admin);
    expect(
      (await sw({ enabled: false, reason: 'Power cut at the store', confirmation: 'off' }))
        .statusCode,
    ).toBe(400);
    const off = await sw({
      enabled: false,
      reason: 'Power cut at the store',
      confirmation: 'SWITCH OFF SKIPA',
    });
    expect(off.statusCode).toBe(200);
    expect(off.json()).toMatchObject({ skipaStatus: 'off' });
    expect(
      (
        await sw({
          enabled: false,
          reason: 'Power cut at the store',
          confirmation: 'SWITCH OFF SKIPA',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await sw({ enabled: true, reason: 'Power is back on now', confirmation: '' })).statusCode,
    ).toBe(200);
  });

  it('the platform switch turns every branch off until it is turned on again', async () => {
    await h.sql.query(`UPDATE branches SET skipa_enabled = true, status = 'live' WHERE id = $1`, [
      fx.branch,
    ]);
    await h.sql.query(`UPDATE organisations SET status = 'live' WHERE id = $1`, [fx.org]);
    const sw = (body: unknown, headers = admin) =>
      h.post('/v1/admin/platform/switch', body, headers);
    expect(
      (await sw({ enabled: false, reason: 'Paystack incident ongoing', confirmation: 'yes' }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await sw(
          { enabled: false, reason: 'Paystack incident ongoing', confirmation: 'SWITCH OFF SKIPA' },
          agent,
        )
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await sw({
          enabled: false,
          reason: 'Paystack incident ongoing',
          confirmation: 'SWITCH OFF SKIPA',
        })
      ).statusCode,
    ).toBe(200);
    expect((await h.modules.tenancy.publicPage(fx.branch)).skipaStatus).toBe('off');
    // Gap 76: every super admin's overview shows it, with why and who.
    expect(
      (await h.get('/v1/admin/overview', agent)).json<{ platform: unknown }>().platform,
    ).toEqual({
      on: false,
      since: expect.any(String) as string,
      reason: 'Paystack incident ongoing',
      by: expect.any(String) as string,
    });
    expect(await h.modules.tenancy.skipaOn(fx.branch)).toBe(false);
    expect(
      (
        await sw({
          enabled: false,
          reason: 'Paystack incident ongoing',
          confirmation: 'SWITCH OFF SKIPA',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await sw({ enabled: true, reason: 'Incident resolved by Paystack', confirmation: '' }))
        .statusCode,
    ).toBe(200);
    expect(await h.modules.tenancy.skipaOn(fx.branch)).toBe(true);
  });
});
