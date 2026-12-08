// The super admin's stores (PRD 11.1, 7.2, SA-04, SA-09, CS-06, CS-07, PY-12, 12.1): create a store
// and invite its head office; change it with a reason; plan changes; the Paystack subaccount; a
// branch; the POS connection; the onboarding checklist with its go-live guard; feature flags;
// platform settings; standard categories; and the list of every staff account. Support agents read.
import { randomBytes } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { branchSettingsFor } from '../../../src/modules/tenancy/repo.ts';
import { identityHarness, staffSession, type IdentityHarness } from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
let admin: Record<string, string>;
let agent: Record<string, string>;
let adminId = '';
let orgId = '';
const hoEmail = `ho.${tag}@store.test`;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const user = async (role: string) =>
  (
    await one<{ id: string }>(
      `INSERT INTO users (organisation_id, email, name, role, status)
       VALUES (NULL, $1, $2, $3, 'active') RETURNING id`,
      [`${role}.${tag}.${randomBytes(2).toString('hex')}@skipa.test`, `Test ${role}`, role],
    )
  ).id;

const patch = (url: string, body: unknown, headers = admin) =>
  h.app.inject({
    method: 'PATCH',
    url,
    payload: body as object,
    headers: { 'x-skipa-client': 'admin/1.0.0', ...headers },
  });

beforeAll(async () => {
  h = await identityHarness();
  adminId = await user('super_admin');
  admin = (await staffSession(h.sql, adminId, 'admin')).headers;
  agent = (await staffSession(h.sql, await user('support_agent'), 'admin')).headers;
});

describe('stores (11.1)', () => {
  it('creates a store in onboarding and invites its first head office', async () => {
    const body = {
      name: `Harbour Grocers ${tag}`,
      legalName: `Harbour Grocers Ltd ${tag}`,
      plan: 'pilot',
      pilotEndsOn: '2027-03-31',
      headOfficeEmail: hoEmail,
      headOfficeName: 'Ada Obi',
    };
    expect((await h.post('/v1/admin/organisations', body, agent)).statusCode).toBe(403);
    expect(
      (await h.post('/v1/admin/organisations', { ...body, pilotEndsOn: undefined }, admin))
        .statusCode,
    ).toBe(400);
    const res = await h.post('/v1/admin/organisations', body, admin);
    expect(res.statusCode).toBe(201);
    const created = res.json<{
      id: string;
      status: string;
      plan: string;
      platformFeeBps: number;
    }>();
    expect(created).toMatchObject({ status: 'onboarding', plan: 'pilot', platformFeeBps: 200 });
    orgId = created.id;
    const ho = await one<{ role: string; status: string; organisation_id: string }>(
      `SELECT role, status, organisation_id FROM users WHERE email = $1`,
      [hoEmail],
    );
    expect(ho).toEqual({ role: 'head_office_admin', status: 'pending', organisation_id: orgId });
    const invite = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE template_key = 'staff_invite'
         AND organisation_id = $1`,
      [orgId],
    );
    expect(invite.n).toBe(1);
    // The same head office email again: 409, and nothing is created.
    expect(
      (await h.post('/v1/admin/organisations', { ...body, name: `Other ${tag}` }, admin))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await one<{ n: number }>(`SELECT count(*)::int AS n FROM organisations WHERE name = $1`, [
          `Other ${tag}`,
        ])
      ).n,
    ).toBe(0);
  });

  it('lists and reads stores; changes need a reason and are audited', async () => {
    const list = await h.get(
      `/v1/admin/organisations?q=${encodeURIComponent(`Grocers ${tag}`)}`,
      agent,
    );
    expect(list.statusCode).toBe(200);
    expect(list.json<{ data: { id: string }[] }>().data.map((o) => o.id)).toEqual([orgId]);
    expect((await h.get(`/v1/admin/organisations/${orgId}`, agent)).json()).toMatchObject({
      id: orgId,
      branches: 0,
      sales30dKobo: 0,
    });

    expect(
      (await patch(`/v1/admin/organisations/${orgId}`, { status: 'paused', reason: '' }))
        .statusCode,
    ).toBe(400);
    const paused = await patch(`/v1/admin/organisations/${orgId}`, {
      status: 'paused',
      reason: 'Store asked to pause for a refit',
    });
    expect(paused.statusCode).toBe(200);
    expect(paused.json()).toMatchObject({ status: 'paused' });
    const audit = await one<{ reason: string }>(
      `SELECT reason FROM audit.audit_log WHERE action = 'organisation.update' AND target_id = $1`,
      [orgId],
    );
    expect(audit.reason).toBe('Store asked to pause for a refit');
    await patch(`/v1/admin/organisations/${orgId}`, {
      status: 'onboarding',
      reason: 'Refit finished early',
    });
  });

  it('changes the plan (SA-09) and creates the Paystack subaccount once (PY-12)', async () => {
    const plan = (body: unknown) => h.post(`/v1/admin/organisations/${orgId}/plan`, body, admin);
    const paid = await plan({
      plan: 'paid',
      platformFeeBps: 250,
      reason: 'Pilot converted to paid',
    });
    expect(paid.json()).toMatchObject({ plan: 'paid', platformFeeBps: 250 });
    expect((await plan({ plan: 'paid', reason: 'Again, by mistake' })).statusCode).toBe(409);

    const sub = (body: unknown) =>
      h.post(`/v1/admin/organisations/${orgId}/subaccount`, body, admin);
    expect((await sub({ bankCode: '000', accountNumber: '0123456789' })).statusCode).toBe(400);
    const created = await sub({ bankCode: '058', accountNumber: '0123456789' });
    expect(created.statusCode).toBe(200);
    expect(created.json<{ paystackSubaccountCode: string }>().paystackSubaccountCode).toMatch(
      /^ACCT_fake/,
    );
    const stored = await one<{ status: string; last4: string }>(
      `SELECT paystack_subaccount_status AS status, settlement_account_last4 AS last4
         FROM organisations WHERE id = $1`,
      [orgId],
    );
    expect(stored).toEqual({ status: 'active', last4: '6789' });
    expect((await sub({ bankCode: '058', accountNumber: '0123456789' })).statusCode).toBe(409);
  });

  it('adds a branch and sets the POS connection (12.1)', async () => {
    const branch = (body: unknown) =>
      h.post(`/v1/admin/organisations/${orgId}/branches`, body, admin);
    const body = { code: 'VI', name: 'Victoria Island', addressLine: '1 Adeola Odeku', area: 'VI' };
    const res = await branch(body);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      organisationId: orgId,
      branchName: 'Victoria Island',
      skipaStatus: 'off',
    });
    expect((await branch(body)).statusCode).toBe(409);

    const pos = (b: unknown) => h.post(`/v1/admin/organisations/${orgId}/pos-connection`, b, admin);
    expect((await pos({ connectorKey: 'mock_pos', mode: 'file' })).statusCode).toBe(400);
    expect((await pos({ connectorKey: 'nope_pos', mode: 'api' })).statusCode).toBe(400);
    const set = await pos({
      connectorKey: 'mock_pos',
      mode: 'api',
      config: { seedOrganisation: 'adunni' },
      skipaTillId: 'TILL-9',
    });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ mode: 'api', connector: 'mock_pos', status: 'testing' });
    const conn = await one<{ config_enc: Buffer | null }>(
      `SELECT config_enc FROM pos_connections WHERE organisation_id = $1`,
      [orgId],
    );
    expect(conn.config_enc?.toString('utf8')).not.toContain('adunni');
  });

  it('keeps the onboarding checklist and approves go-live only when everything else is done', async () => {
    const get = async () =>
      (await h.get(`/v1/admin/organisations/${orgId}/onboarding`, agent)).json<{
        steps: { key: string; status: string }[];
      }>().steps;
    const status = (steps: { key: string; status: string }[], key: string) =>
      steps.find((s) => s.key === key)?.status;
    const before = await get();
    expect(status(before, 'paystack_subaccount')).toBe('done');
    expect(status(before, 'agreement_signed')).toBe('now');
    expect(status(before, 'baselines_collected')).toBe('not_applicable'); // paid plan

    const step = (key: string, body: unknown) =>
      h.put(`/v1/admin/organisations/${orgId}/onboarding/${key}`, body, admin);
    expect((await step('go_live_approved', { status: 'done' })).statusCode).toBe(409);
    expect((await step('nonsense', { status: 'done' })).statusCode).toBe(404);
    for (const key of [
      'agreement_signed',
      'pos_connected',
      'catalogue_imported',
      'weights_complete',
      'staff_invited',
      'qr_printed',
    ])
      expect((await step(key, { status: 'done', note: 'checked on site' })).statusCode).toBe(200);
    const live = await step('go_live_approved', { status: 'done' });
    expect(live.statusCode).toBe(200);
    expect(
      status(live.json<{ steps: { key: string; status: string }[] }>().steps, 'go_live_approved'),
    ).toBe('done');
    const signed = await one<{ on: string | null }>(
      `SELECT agreement_signed_on::text AS on FROM organisations WHERE id = $1`,
      [orgId],
    );
    expect(signed.on).not.toBeNull();
  });

  it('store list figures, its branches and the bank list (gaps 77, 78, 80)', async () => {
    expect((await h.get(`/v1/admin/organisations/${orgId}`, agent)).json()).toMatchObject({
      branches: 1,
      branchesLive: 0,
      branchesOnboarding: 1,
      city: 'Lagos',
      syncFailures24h: 0,
    });
    const branches = await h.get(`/v1/admin/organisations/${orgId}/branches`, agent);
    expect(branches.statusCode).toBe(200);
    expect(branches.json()).toEqual([
      expect.objectContaining({
        code: 'VI',
        name: 'Victoria Island',
        status: 'onboarding',
        skipaStatus: 'off',
        switchedOffAt: null,
      }),
    ]);
    expect(
      (await h.get('/v1/admin/organisations/00000000-0000-4000-8000-000000000000/branches', agent))
        .statusCode,
    ).toBe(404);

    const calls = h.paystack.bankListCalls;
    const banks = await h.get('/v1/admin/banks', agent);
    expect(banks.statusCode).toBe(200);
    expect(banks.json<{ name: string }[]>().map((b) => b.name)).toEqual([
      'Access Bank',
      'Guaranty Trust Bank',
    ]);
    await h.get('/v1/admin/banks', admin);
    expect(h.paystack.bankListCalls).toBeLessThanOrEqual(calls + 1);
  });

  it('onboarding context: contacts, target date, POS test and step detail (gap 79)', async () => {
    const url = `/v1/admin/organisations/${orgId}`;
    const reason = 'Kick-off call with the store';
    expect(
      (await patch(url, { itContact: { name: 'Bola IT', phone: '0803' }, reason })).statusCode,
    ).toBe(400);
    expect(
      (
        await patch(url, {
          skipaLeadUserId: '00000000-0000-4000-8000-000000000000',
          reason,
        })
      ).statusCode,
    ).toBe(400);
    const saved = await patch(url, {
      targetGoLiveOn: '2027-01-20',
      itContact: { name: 'Bola IT', email: 'Bola.IT@store.test', phone: '+234 803 000 0000' },
      skipaLeadUserId: adminId,
      reason,
    });
    expect(saved.statusCode).toBe(200);

    const page = (await h.get(`${url}/onboarding`, agent)).json<{
      targetGoLiveOn: string;
      contacts: Record<string, unknown>;
      stagingTest: { status: string };
      steps: { key: string; detail: string | null }[];
    }>();
    expect(page.targetGoLiveOn).toBe('2027-01-20');
    expect(page.contacts).toEqual({
      headOffice: { name: expect.any(String) as string, email: hoEmail },
      it: { name: 'Bola IT', email: 'bola.it@store.test', phone: '+2348030000000' },
      skipaLead: { id: adminId, name: 'Test super_admin' },
    });
    expect(page.stagingTest).toMatchObject({ status: 'not_run', lastSyncAt: null });
    const detail = (key: string) => page.steps.find((s) => s.key === key)?.detail;
    expect(detail('paystack_subaccount')).toMatch(/^ACCT_fake[0-9a-f]+ · Test Bank$/);
    expect(detail('pos_connected')).toBe('mock_pos · api · testing');
    expect(detail('go_live_approved')).toBe('Target 2027-01-20');
    expect(detail('agreement_signed')).toMatch(/^Signed \d{4}-\d{2}-\d{2}$/);

    // A failed catalogue sync shows on the test and in the store list's last 24 hours.
    await h.sql.query(
      `INSERT INTO pos_sync_runs (organisation_id, kind, status, error_code, started_at)
       VALUES ($1, 'catalogue_pull', 'failed', 'POS-010', $2)`,
      [orgId, h.clock.now()],
    );
    expect(
      (await h.get(`${url}/onboarding`, agent)).json<{ stagingTest: unknown }>().stagingTest,
    ).toMatchObject({ status: 'failed', errorCode: 'POS-010' });
    expect((await h.get(url, agent)).json()).toMatchObject({ syncFailures24h: 1 });

    // Clearing.
    await patch(url, { itContact: null, skipaLeadUserId: null, targetGoLiveOn: null, reason });
    expect(
      (await h.get(`${url}/onboarding`, agent)).json<{ contacts: { it: unknown } }>().contacts.it,
    ).toBeNull();
  });
});

describe('platform configuration (SA-04, CS-06, 7.2)', () => {
  it('feature flags change with a reason and a valid rollout', async () => {
    await h.sql.query(
      `INSERT INTO feature_flags (key, description) VALUES ($1, 'Test flag') ON CONFLICT DO NOTHING`,
      [`test_flag_${tag}`],
    );
    expect(
      (await h.get('/v1/admin/feature-flags', agent))
        .json<{ key: string }[]>()
        .some((f) => f.key === `test_flag_${tag}`),
    ).toBe(true);
    const url = `/v1/admin/feature-flags/test_flag_${tag}`;
    expect((await patch(url, { enabled: true, reason: 'x' })).statusCode).toBe(400);
    expect(
      (await patch(url, { rollout: { percent: 150 }, reason: 'Rolling out' })).statusCode,
    ).toBe(400);
    const on = await patch(url, {
      enabled: true,
      rollout: { organisationIds: [orgId] },
      reason: 'Pilot first',
    });
    expect(on.json()).toMatchObject({
      enabled: true,
      rollout: { organisationIds: [orgId] },
      updatedByName: 'Test super_admin',
    });
    expect(
      (await patch('/v1/admin/feature-flags/missing_flag', { enabled: true, reason: 'Turning on' }))
        .statusCode,
    ).toBe(404);
    expect(
      (await patch(url, { enabled: false, reason: 'Support may not' }, agent)).statusCode,
    ).toBe(403);
    // Other test files compare the seeded flags exactly.
    await h.sql.query(`DELETE FROM feature_flags WHERE key = $1`, [`test_flag_${tag}`]);
  });

  it('platform settings change key by key and feed the modules that read them', async () => {
    expect((await patch('/v1/admin/settings', { emailDailyReserve: 500 })).statusCode).toBe(400);
    const res = await patch('/v1/admin/settings', { chargebackReserveLowWaterKobo: 25_000_000 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ chargebackReserveLowWaterKobo: 25_000_000 });
    expect((await h.get('/v1/admin/settings', agent)).json()).toMatchObject({
      chargebackReserveLowWaterKobo: 25_000_000,
    });
    await h.sql.query(`DELETE FROM platform_settings WHERE key = 'chargebackReserveLowWaterKobo'`);
  });

  it('platform defaults are checked like branch settings and start new branches (gap 99)', async () => {
    const set = (defaults: unknown) => patch('/v1/admin/settings', { defaults });
    expect((await set({ randomCheckRatePct: 7 })).statusCode).toBe(400);
    expect((await set({ cartMaxItems: 'twenty' })).statusCode).toBe(400);
    expect((await set({ cartMaxItems: 5000 })).statusCode).toBe(400);
    expect((await set({ weightToleranceBps: 10 })).statusCode).toBe(400);
    const defaults = {
      priceThresholdKobo: 3_000_000,
      largeBasketItems: 12,
      randomCheckRatePct: 10,
      weightToleranceBps: 250,
      stalePriceHours: 12,
    };
    expect((await set(defaults)).statusCode).toBe(200);
    try {
      const res = await h.post(
        `/v1/admin/organisations/${orgId}/branches`,
        { code: 'LK', name: 'Lekki', addressLine: '2 Admiralty Way', area: 'Lekki' },
        admin,
      );
      expect(res.statusCode).toBe(201);
      const branch = await one<{ id: string; rate: number }>(
        `SELECT id, random_check_rate_pct AS rate FROM branches
          WHERE organisation_id = $1 AND code = 'LK'`,
        [orgId],
      );
      expect(branch.rate).toBe(10);
      // The settings row is made the first time anything reads the branch's settings.
      await h.db.withPlatformTx((tx) => branchSettingsFor(tx, branch.id, orgId));
      const row = await one<Record<string, number>>(
        `SELECT price_threshold_kobo, large_basket_items, weight_tolerance_bps, stale_price_hours
           FROM branch_settings WHERE branch_id = $1`,
        [branch.id],
      );
      expect(row).toEqual({
        price_threshold_kobo: '3000000',
        large_basket_items: 12,
        weight_tolerance_bps: 250,
        stale_price_hours: 12,
      });
    } finally {
      await h.sql.query(`DELETE FROM platform_settings WHERE key = 'defaults'`);
    }
  });

  it('standard categories are added once and listed', async () => {
    const body = {
      id: '00000000-0000-0000-0000-000000000000',
      key: `frozen_${tag}`,
      name: 'Frozen food',
      defaultCheckLevel: 'extra',
      active: true,
    };
    const created = await h.post('/v1/admin/standard-categories', body, admin);
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ key: `frozen_${tag}`, defaultCheckLevel: 'extra' });
    expect((await h.post('/v1/admin/standard-categories', body, admin)).statusCode).toBe(409);
    expect(
      (await h.get('/v1/admin/standard-categories', agent))
        .json<{ key: string }[]>()
        .some((c) => c.key === `frozen_${tag}`),
    ).toBe(true);
    // Gap 99: renamed and retired with an audit entry; the key stays.
    const id = created.json<{ id: string }>().id;
    const url = `/v1/admin/standard-categories/${id}`;
    expect((await patch(url, {})).statusCode).toBe(400);
    expect((await patch(url, { active: false }, agent)).statusCode).toBe(403);
    expect(
      (
        await patch('/v1/admin/standard-categories/00000000-0000-4000-8000-000000000000', {
          active: false,
        })
      ).statusCode,
    ).toBe(404);
    const retired = await patch(url, { name: 'Frozen and chilled', active: false });
    expect(retired.statusCode).toBe(200);
    expect(retired.json()).toMatchObject({
      key: `frozen_${tag}`,
      name: 'Frozen and chilled',
      active: false,
    });
    const audit = await one<{ before: unknown; after: unknown }>(
      `SELECT before, after FROM audit.audit_log
        WHERE action = 'standard_category.update' AND target_id = $1`,
      [id],
    );
    expect(audit).toEqual({
      before: { name: 'Frozen food', active: true },
      after: { name: 'Frozen and chilled', active: false },
    });
    await h.sql.query(`DELETE FROM standard_categories WHERE key = $1`, [`frozen_${tag}`]);
  });

  it('invites the Skipa team, counts the tabs and ends sessions with a reason (gap 100)', async () => {
    const before = (await h.get('/v1/admin/users/summary', agent)).json<{
      all: number;
      skipaTeam: number;
      liveSessions: number;
    }>();
    expect(before.skipaTeam).toBeGreaterThan(0);
    expect(before.liveSessions).toBeGreaterThan(0);

    const email = `agent.${tag}@skipa.test`;
    const invite = (body: unknown, headers = admin) => h.post('/v1/admin/users', body, headers);
    const body = { name: 'Bisi Agent', email, role: 'support_agent' };
    expect((await invite(body, agent)).statusCode).toBe(403);
    const sent = await invite(body);
    expect(sent.statusCode).toBe(201);
    expect(sent.json()).toMatchObject({
      email,
      role: 'support_agent',
      status: 'pending',
      organisationName: null,
    });
    expect((await invite(body)).statusCode).toBe(400);
    const message = await h.lastMessage(email);
    expect(message?.text).toMatch(/https:\/\/admin\.skipa\.test\/invite\//);
    expect((await h.get('/v1/admin/users/summary', agent)).json()).toMatchObject({
      all: before.all + 1,
      skipaTeam: before.skipaTeam + 1,
    });
    const team = await h.get(`/v1/admin/users?scope=skipa_team&q=${email}`, agent);
    expect(team.json<{ data: { email: string }[] }>().data.map((u) => u.email)).toEqual([email]);
    expect((await h.get('/v1/admin/users?scope=everyone', agent)).statusCode).toBe(400);

    // Ending someone's sessions: super admin, a reason, not their own; audited with a masked IP.
    const agentId = await user('support_agent');
    await staffSession(h.sql, agentId, 'admin');
    const end = (id: string, reason: string, headers = admin) =>
      h.app.inject({
        method: 'DELETE',
        url: `/v1/admin/users/${id}/sessions`,
        payload: { reason },
        headers: { 'x-skipa-client': 'admin/1.0.0', ...headers },
        remoteAddress: '102.89.34.7',
      });
    expect((await end(agentId, 'Lost laptop reported', agent)).statusCode).toBe(403);
    expect((await end(agentId, 'short')).statusCode).toBe(400);
    expect((await end(adminId, 'Ending my own sessions')).statusCode).toBe(409);
    expect((await end(agentId, `Lost laptop reported ${tag}`)).statusCode).toBe(204);
    const live = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM sessions
        WHERE subject_id = $1 AND revoked_at IS NULL`,
      [agentId],
    );
    expect(live.n).toBe(0);
    const log = await h.get(
      `/v1/admin/audit-log?q=${encodeURIComponent(`laptop reported ${tag}`)}`,
      agent,
    );
    expect(log.json<{ data: unknown[] }>().data).toEqual([
      expect.objectContaining({
        action: 'user.sessions.end',
        targetId: agentId,
        organisationName: null,
        ip: '102.89.•.•',
      }),
    ]);
    // A store change names its store; % and _ are searched as themselves.
    const byStore = await h.get(
      `/v1/admin/audit-log?q=${encodeURIComponent(`Harbour Grocers ${tag}`)}`,
      agent,
    );
    expect(
      byStore.json<{ data: { organisationName: string | null }[] }>().data.length,
    ).toBeGreaterThan(0);
    expect(
      byStore
        .json<{ data: { organisationName: string | null }[] }>()
        .data.every((e) => e.organisationName === `Harbour Grocers ${tag}`),
    ).toBe(true);
    expect(
      (await h.get('/v1/admin/audit-log?q=%25%25%25', agent)).json<{ data: unknown[] }>().data,
    ).toEqual([]);
  });

  it('lists every staff account with its store', async () => {
    const res = await h.get(`/v1/admin/users?q=${encodeURIComponent(hoEmail)}`, agent);
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: unknown[] }>().data).toEqual([
      expect.objectContaining({
        email: hoEmail,
        role: 'head_office_admin',
        status: 'pending',
        organisationName: `Harbour Grocers ${tag}`,
      }),
    ]);
  });
});
