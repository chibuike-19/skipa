// Store staff management: invites by email for every role, resend, cancel, change, remove,
// scope and audit (RB-01, RB-03, RB-04, NF-28; AD §6.3).
import { randomBytes, randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { identityHarness, staffFixture, staffSession, type IdentityHarness } from './harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
let otherBranch: string;
let headOffice: { id: string; headers: Record<string, string> };
let manager: { id: string; headers: Record<string, string> };

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, 'Team');
  const { rows } = await h.sql.query<{ id: string }>(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
     VALUES ($1, 'IK', 'Ikeja', '2 Isaac John', 'Ikeja', 'live') RETURNING id`,
    [fx.org],
  );
  otherBranch = rows[0]?.id ?? '';
  const ho = await fx.user('head_office_admin');
  headOffice = { id: ho.id, headers: (await staffSession(h.sql, ho.id)).headers };
  const m = await fx.user('store_manager'); // assigned to fx.branch only
  manager = { id: m.id, headers: (await staffSession(h.sql, m.id)).headers };
});

const email = (tag: string) => `${tag}.${randomBytes(3).toString('hex')}@team.test`;
const key = () => ({ 'idempotency-key': randomUUID() });

async function invite(
  as: Record<string, string>,
  body: { name?: string; email?: string; role: string; branchIds: string[] },
  extra: Record<string, string> = key(),
) {
  return h.post(
    '/v1/store/staff/invites',
    { name: 'New Person', email: email('new'), ...body },
    { ...as, ...extra },
  );
}

async function inviteLink(to: string) {
  const message = await h.lastMessage(to);
  const link = /https:\/\/\S+\/invite\/(\S+)/.exec(message?.text ?? '');
  return { message, url: link?.[0], token: link?.[1] ?? '' };
}

const patch = (as: Record<string, string>, userId: string, body: object) =>
  h.app.inject({ method: 'PATCH', url: `/v1/store/staff/${userId}`, headers: as, payload: body });
const del = (as: Record<string, string>, url: string) =>
  h.app.inject({ method: 'DELETE', url, headers: as });

describe('the branches a session lists (GET /v1/auth/session)', () => {
  const me = async (headers: Record<string, string>) => {
    const res = await h.get('/v1/auth/session', headers);
    expect(res.statusCode).toBe(200);
    return res.json<{ branchIds: string[]; branches: { id: string; name: string }[] }>();
  };

  it('head office lists every branch of its own organisation, though none is assigned', async () => {
    await staffFixture(h.sql, 'Elsewhere'); // another store's branch must not show
    const session = await me(headOffice.headers);
    expect(session.branchIds).toEqual([fx.branch, otherBranch].sort());
    expect(session.branches.map((b) => b.id)).toEqual(session.branchIds);
    expect(session.branches.map((b) => b.name).sort()).toEqual(['Branch Team', 'Ikeja']);
  });

  it('a manager lists only the branches assigned to them', async () => {
    expect((await me(manager.headers)).branchIds).toEqual([fx.branch]);
  });
});

describe('invites (RB-03, NF-28)', () => {
  it('ac-RB-03: head office invites a manager by email; the link is single use and 7 days', async () => {
    const to = email('mgr');
    const res = await invite(headOffice.headers, {
      email: to,
      role: 'store_manager',
      branchIds: [fx.branch, otherBranch],
    });
    expect(res.statusCode).toBe(201);
    const member = res.json<{ id: string }>();
    expect(member).toMatchObject({
      email: to,
      role: 'store_manager',
      status: 'pending',
      branchIds: [fx.branch, otherBranch].sort(),
      activeSessions: 0,
    });

    const { message, url, token } = await inviteLink(to);
    expect(message?.subject).toMatch(/ invited you to Org Team on Skipa$/);
    expect(url?.startsWith('https://stores.skipa.test/invite/')).toBe(true);
    expect(message?.text).toContain('as a store manager');
    const info = await h.get(`/v1/auth/invites/${token}`);
    expect(info.json()).toMatchObject({ email: to, role: 'store_manager', status: 'pending' });

    const { rows } = await h.sql.query<{ expires_at: Date }>(
      `SELECT expires_at FROM staff_invites WHERE user_id = $1`,
      [member.id],
    );
    const days = ((rows[0]?.expires_at.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7);
  });

  it('ac-RB-03: exit checkers are invited by email too, with an exit app link and one branch', async () => {
    const to = email('chk');
    const res = await invite(manager.headers, {
      email: to,
      role: 'exit_checker',
      branchIds: [fx.branch],
    });
    expect(res.statusCode).toBe(201);
    expect((await inviteLink(to)).url?.startsWith('https://exit.skipa.test/invite/')).toBe(true);

    const two = await invite(headOffice.headers, {
      role: 'exit_checker',
      branchIds: [fx.branch, otherBranch],
    });
    expect(two.statusCode).toBe(400);
    expect(two.json()).toMatchObject({
      error: { details: { field: 'branchIds', reason: 'exactly_one' } },
    });
  });

  it('the invited person signs in with the link and becomes active', async () => {
    const to = email('join');
    await invite(headOffice.headers, { email: to, role: 'exit_checker', branchIds: [fx.branch] });
    const { token } = await inviteLink(to);
    const device = await h.device('exit/1.0.0');
    const headers = { 'x-skipa-device': device, 'x-skipa-client': 'exit/1.0.0' };
    const challenge = await h.post(
      '/v1/auth/otp',
      { destination: to, purpose: 'staff_sign_in', surface: 'exit', inviteToken: token },
      headers,
    );
    const code = /\b(\d{6})\b/.exec((await h.lastMessage(to))?.text ?? '')?.[1];
    const verify = await h.post(
      '/v1/auth/otp/verify',
      { challengeId: challenge.json<{ challengeId: string }>().challengeId, code },
      headers,
    );
    expect(verify.json()).toMatchObject({ surface: 'exit' });
    const list = (await h.get('/v1/store/staff', headOffice.headers)).json<
      { email: string; status: string; activeSessions: number }[]
    >();
    expect(list.find((m) => m.email === to)).toMatchObject({ status: 'active', activeSessions: 1 });
  });

  it('managers cannot invite head office or for branches they do not run', async () => {
    const ho = await invite(manager.headers, { role: 'head_office_admin', branchIds: [] });
    expect(ho.json()).toMatchObject({ error: { code: 'AUTH-005' } });
    const elsewhere = await invite(manager.headers, {
      role: 'exit_checker',
      branchIds: [otherBranch],
    });
    expect(elsewhere.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('refuses an email that already has an account or a pending invite', async () => {
    const to = email('dup');
    await invite(headOffice.headers, { email: to, role: 'exit_checker', branchIds: [fx.branch] });
    const again = await invite(headOffice.headers, {
      email: to.toUpperCase(),
      role: 'exit_checker',
      branchIds: [fx.branch],
    });
    expect(again.json()).toMatchObject({
      error: { code: 'SYS-400', details: { field: 'email', reason: 'already_invited' } },
    });
    const { rows } = await h.sql.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [
      manager.id,
    ]);
    const taken = await invite(headOffice.headers, {
      email: rows[0]?.email ?? '',
      role: 'exit_checker',
      branchIds: [fx.branch],
    });
    expect(taken.json()).toMatchObject({ error: { details: { reason: 'already_registered' } } });
  });

  it('replays a repeated request with the same Idempotency-Key (one invite)', async () => {
    const to = email('idem');
    const headers = key();
    const body = { email: to, role: 'exit_checker', branchIds: [fx.branch] };
    const first = await invite(headOffice.headers, body, headers);
    const second = await invite(headOffice.headers, body, headers);
    expect(second.statusCode).toBe(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.json()).toEqual(first.json());
    const { rows } = await h.sql.query(`SELECT 1 FROM staff_invites WHERE email = $1`, [to]);
    expect(rows).toHaveLength(1);
  });

  it('requires an Idempotency-Key', async () => {
    const res = await invite(
      headOffice.headers,
      { role: 'exit_checker', branchIds: [fx.branch] },
      {},
    );
    expect(res.statusCode).toBe(400);
  });

  it('resend issues a new link and the old one stops working', async () => {
    const to = email('resend');
    const res = await invite(headOffice.headers, {
      email: to,
      role: 'exit_checker',
      branchIds: [fx.branch],
    });
    const { id } = res.json<{ id: string }>();
    const old = (await inviteLink(to)).token;
    const resent = await h.post(
      `/v1/store/staff/${id}/invite/resend`,
      undefined,
      headOffice.headers,
    );
    expect(resent.statusCode).toBe(204);
    const fresh = (await inviteLink(to)).token;
    expect(fresh).not.toBe(old);
    expect((await h.get(`/v1/auth/invites/${old}`)).statusCode).toBe(404);
    expect((await h.get(`/v1/auth/invites/${fresh}`)).json()).toMatchObject({ status: 'pending' });
  });

  it('cancel ends the invite and the pending account', async () => {
    const to = email('cancel');
    const { id } = (
      await invite(headOffice.headers, { email: to, role: 'exit_checker', branchIds: [fx.branch] })
    ).json<{ id: string }>();
    const { token } = await inviteLink(to);
    expect((await del(headOffice.headers, `/v1/store/staff/${id}/invite`)).statusCode).toBe(204);
    expect((await h.get(`/v1/auth/invites/${token}`)).json()).toMatchObject({
      status: 'cancelled',
    });
    const list = (await h.get('/v1/store/staff', headOffice.headers)).json<{ id: string }[]>();
    expect(list.some((m) => m.id === id)).toBe(false);
    // A removed person can be invited again.
    const again = await invite(headOffice.headers, {
      email: to,
      role: 'store_manager',
      branchIds: [fx.branch],
    });
    expect(again.statusCode).toBe(201);
    expect(again.json()).toMatchObject({ id, role: 'store_manager', status: 'pending' });
  });

  it('expires pending invites after 7 days (invites.expire)', async () => {
    const to = email('old');
    const { id } = (
      await invite(headOffice.headers, { email: to, role: 'exit_checker', branchIds: [fx.branch] })
    ).json<{ id: string }>();
    await h.sql.query(
      `UPDATE staff_invites SET expires_at = now() - interval '1 minute' WHERE user_id = $1`,
      [id],
    );
    expect(await h.modules.staff.expireInvites()).toBeGreaterThanOrEqual(1);
    const { rows } = await h.sql.query(`SELECT status FROM staff_invites WHERE user_id = $1`, [id]);
    expect(rows).toEqual([{ status: 'expired' }]);
  });

  it('writes the audit log and the staff_invited event', async () => {
    const to = email('audit');
    const { id } = (
      await invite(headOffice.headers, { email: to, role: 'exit_checker', branchIds: [fx.branch] })
    ).json<{ id: string }>();
    const audit = await h.sql.query(
      `SELECT actor_id, action, after FROM audit.audit_log WHERE target_id = $1`,
      [id],
    );
    expect(audit.rows).toEqual([
      {
        actor_id: headOffice.id,
        action: 'staff.invite',
        after: { role: 'exit_checker', branchIds: [fx.branch] },
      },
    ]);
    const event = await h.sql.query(
      `SELECT properties FROM analytics.events WHERE event_name = 'staff_invited' AND user_id = $1
       ORDER BY occurred_at DESC LIMIT 1`,
      [headOffice.id],
    );
    expect(event.rows).toEqual([{ properties: { role: 'exit_checker', channel: 'email' } }]);
  });
});

describe('invite rate (AD §6.2)', () => {
  it('allows 30 invites per organisation per hour', async () => {
    const own = await staffFixture(h.sql, 'Busy');
    const ho = await own.user('head_office_admin');
    const { headers } = await staffSession(h.sql, ho.id);
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) {
      const res = await invite(headers, { role: 'exit_checker', branchIds: [own.branch] });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 30).every((s) => s === 201)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});

describe('changes and removal (RB-03, RB-04)', () => {
  async function activeChecker() {
    const checker = await fx.user('exit_checker');
    const session = await staffSession(h.sql, checker.id, 'exit', fx.branch);
    return { ...checker, session };
  }

  it('ac-RB-04: suspending takes effect at once and is audited with a reason', async () => {
    const checker = await activeChecker();
    const res = await patch(headOffice.headers, checker.id, {
      status: 'suspended',
      reason: 'Left early twice',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'suspended', activeSessions: 0 });
    expect((await h.get('/v1/auth/session', checker.session.headers)).statusCode).toBe(401);
    const audit = await h.sql.query(
      `SELECT action, before, after, reason FROM audit.audit_log WHERE target_id = $1`,
      [checker.id],
    );
    expect(audit.rows).toEqual([
      {
        action: 'staff.update',
        before: { status: 'active', role: 'exit_checker', branchIds: [fx.branch] },
        after: { status: 'suspended', role: 'exit_checker', branchIds: [fx.branch] },
        reason: 'Left early twice',
      },
    ]);
    const back = await patch(headOffice.headers, checker.id, { status: 'active', reason: 'Spoke' });
    expect(back.json()).toMatchObject({ status: 'active' });
  });

  it('moving an exit checker to another branch ends their exit session', async () => {
    const checker = await activeChecker();
    const res = await patch(headOffice.headers, checker.id, {
      branchIds: [otherBranch],
      reason: 'Moved to Ikeja',
    });
    expect(res.json()).toMatchObject({ branchIds: [otherBranch] });
    expect((await h.get('/v1/auth/session', checker.session.headers)).statusCode).toBe(401);
  });

  it('requires a reason and refuses changes to yourself', async () => {
    const checker = await activeChecker();
    const noReason = await patch(headOffice.headers, checker.id, {
      status: 'suspended',
      reason: ' ',
    });
    expect(noReason.json()).toMatchObject({ error: { details: { field: 'reason' } } });
    const self = await patch(headOffice.headers, headOffice.id, {
      status: 'suspended',
      reason: 'test',
    });
    expect(self.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('a manager cannot promote someone to head office', async () => {
    const checker = await activeChecker();
    const res = await patch(manager.headers, checker.id, {
      role: 'head_office_admin',
      reason: 'promotion',
    });
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('removing someone ends their sessions and takes them off the list', async () => {
    const checker = await activeChecker();
    expect((await del(manager.headers, `/v1/store/staff/${checker.id}`)).statusCode).toBe(204);
    expect((await h.get('/v1/auth/session', checker.session.headers)).statusCode).toBe(401);
    const list = (await h.get('/v1/store/staff', headOffice.headers)).json<{ id: string }[]>();
    expect(list.some((m) => m.id === checker.id)).toBe(false);
  });

  it('removing someone keeps the optional reason in the audit log', async () => {
    const checker = await activeChecker();
    const res = await h.app.inject({
      method: 'DELETE',
      url: `/v1/store/staff/${checker.id}`,
      headers: headOffice.headers,
      payload: { reason: 'Contract ended' },
    });
    expect(res.statusCode).toBe(204);
    const audit = await h.sql.query(
      `SELECT action, reason FROM audit.audit_log WHERE target_id = $1`,
      [checker.id],
    );
    expect(audit.rows).toEqual([{ action: 'staff.remove', reason: 'Contract ended' }]);
  });

  it('lists someone’s devices and signs one out without suspending them', async () => {
    const checker = await activeChecker();
    const second = await staffSession(h.sql, checker.id, 'exit', fx.branch);
    const url = `/v1/store/staff/${checker.id}/sessions`;
    const listed = await h.get(url, manager.headers);
    expect(listed.statusCode).toBe(200);
    const sessions = listed.json<{ id: string; surface: string; current: boolean }[]>();
    expect(sessions).toHaveLength(2);
    expect(sessions.every((x) => x.surface === 'exit' && !x.current)).toBe(true);

    const { rows } = await h.sql.query<{ id: string }>(
      `SELECT id FROM sessions WHERE subject_id = $1 AND token_hash = sha256($2::bytea)`,
      [checker.id, Buffer.from(second.token)],
    );
    const target = rows[0]?.id ?? '';
    const ended = await h.app.inject({
      method: 'DELETE',
      url: `${url}/${target}`,
      headers: manager.headers,
      payload: { reason: 'Lost phone' },
    });
    expect(ended.statusCode).toBe(204);
    expect((await h.get('/v1/auth/session', second.headers)).statusCode).toBe(401);
    expect((await h.get('/v1/auth/session', checker.session.headers)).statusCode).toBe(200);
    expect((await h.get(url, manager.headers)).json<unknown[]>()).toHaveLength(1);
    const audit = await h.sql.query(
      `SELECT action, reason FROM audit.audit_log WHERE target_id = $1`,
      [checker.id],
    );
    expect(audit.rows).toEqual([{ action: 'staff.session.end', reason: 'Lost phone' }]);

    // Once ended, or someone else's session: not found. Another store: not found.
    expect((await del(manager.headers, `${url}/${target}`)).statusCode).toBe(404);
    const other = await staffFixture(h.sql, `Team-other-${randomBytes(2).toString('hex')}`);
    const theirs = await staffSession(h.sql, (await other.user('head_office_admin')).id);
    expect((await h.get(url, theirs.headers)).statusCode).toBe(404);
  });
});

describe('scope and isolation (RB-01, DM-04)', () => {
  it('a manager sees staff of their branches; head office sees the organisation', async () => {
    const ikejaChecker = await fx.user('exit_checker');
    await h.sql.query(`UPDATE user_branches SET branch_id = $2 WHERE user_id = $1`, [
      ikejaChecker.id,
      otherBranch,
    ]);
    const managerView = (await h.get('/v1/store/staff', manager.headers)).json<{ id: string }[]>();
    const hoView = (await h.get('/v1/store/staff', headOffice.headers)).json<{ id: string }[]>();
    expect(managerView.some((m) => m.id === ikejaChecker.id)).toBe(false);
    expect(hoView.some((m) => m.id === ikejaChecker.id)).toBe(true);
    expect(hoView.some((m) => m.id === headOffice.id)).toBe(true);
    // A manager cannot act on someone outside their branches either.
    const res = await patch(manager.headers, ikejaChecker.id, {
      status: 'suspended',
      reason: 'x y z',
    });
    expect(res.statusCode).toBe(404);
  });

  it('another organisation cannot see or change these staff', async () => {
    const other = await staffFixture(h.sql, 'Rival');
    const rivalHo = await other.user('head_office_admin');
    const { headers } = await staffSession(h.sql, rivalHo.id);
    const list = (await h.get('/v1/store/staff', headers)).json<{ id: string }[]>();
    expect(list.map((m) => m.id)).toEqual([rivalHo.id]);
    const res = await patch(headers, manager.id, { status: 'suspended', reason: 'hostile' });
    expect(res.statusCode).toBe(404);
    const invited = await invite(headers, { role: 'exit_checker', branchIds: [fx.branch] });
    expect(invited.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('is for store managers and head office only', async () => {
    const checker = await fx.user('exit_checker');
    const exit = await staffSession(h.sql, checker.id, 'exit', fx.branch);
    expect((await h.get('/v1/store/staff', exit.headers)).json()).toMatchObject({
      error: { code: 'AUTH-005' },
    });
    expect((await h.get('/v1/store/staff')).statusCode).toBe(401);
  });
});

describe('Skipa team invites (SA-01, AUTH-010)', () => {
  it('blocks a second super admin while the second step is off', async () => {
    await fx.user('super_admin', 'active', null);
    await expect(
      h.db.withPlatformTx((tx) => h.modules.staff.assertCanInviteSkipaTeam(tx, 'super_admin')),
    ).rejects.toMatchObject({ code: 'AUTH-010' });
    await expect(
      h.db.withPlatformTx((tx) => h.modules.staff.assertCanInviteSkipaTeam(tx, 'support_agent')),
    ).resolves.toBeUndefined();
  });
});
