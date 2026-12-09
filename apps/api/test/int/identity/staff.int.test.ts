// Staff identity: email codes for every staff role, sessions per surface, exit hand-over, super
// admin second step and sign-in log, invites (RB-01–03, RB-06, SA-01, NF-27, NF-28, SD-22).
import { createHash, randomBytes } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { totp } from '../../../src/platform/totp.ts';
import { identityHarness, staffFixture, type IdentityHarness } from './harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, 'staff');
});

const bearer = (token: string, app = 'store') => ({
  authorization: `Bearer ${token}`,
  'x-skipa-client': `${app}/1.0.0`,
});

async function signIn(
  email: string,
  options: {
    app?: 'exit' | 'store' | 'admin';
    purpose?: 'staff_sign_in' | 'admin_sign_in';
    inviteToken?: string;
    exitDeviceLabel?: string;
  } = {},
) {
  const app = options.app ?? 'store';
  const device = await h.device(`${app}/1.0.0`);
  const headers = { 'x-skipa-device': device, 'x-skipa-client': `${app}/1.0.0` };
  const request = await h.post(
    '/v1/auth/otp',
    {
      destination: email,
      purpose: options.purpose ?? (app === 'admin' ? 'admin_sign_in' : 'staff_sign_in'),
      ...(app !== 'admin' && { surface: app }),
      ...(options.inviteToken !== undefined && { inviteToken: options.inviteToken }),
    },
    headers,
  );
  const { challengeId } = request.json<{ challengeId: string }>();
  const message = await h.lastMessage(email);
  const code = /\b(\d{6})\b/.exec(message?.text ?? '')?.[1] ?? '999999';
  const verify = await h.post(
    '/v1/auth/otp/verify',
    {
      challengeId,
      code,
      ...(options.exitDeviceLabel !== undefined && { exitDeviceLabel: options.exitDeviceLabel }),
    },
    headers,
  );
  return { request, verify, device, message };
}

const tokenOf = (res: { json: () => unknown }) => (res.json() as { token: string }).token;

describe('staff sign-in by email code (RB-02, AD-04)', () => {
  it('ac-RB-02: a store manager signs in to the store app and reads their identity', async () => {
    const manager = await fx.user('store_manager');
    const { verify, message } = await signIn(manager.email);
    expect(message?.subject).toBe('Your Skipa sign-in code');
    expect(verify.statusCode).toBe(200);
    expect(verify.json()).toMatchObject({ surface: 'store' });
    expect(String(verify.headers['set-cookie'])).toContain('__Host-skipa_store=');

    const me = await h.get('/v1/auth/session', bearer(tokenOf(verify)));
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      id: manager.id,
      role: 'store_manager',
      organisationId: fx.org,
      branchIds: [fx.branch],
      plan: 'pilot',
    });
    expect(typeof me.json<{ organisationName: unknown }>().organisationName).toBe('string');
    expect(me.json()).not.toHaveProperty('secondStep');
    const { name: branchName } = (
      await h.sql.query<{ name: string }>(`SELECT name FROM branches WHERE id = $1`, [fx.branch])
    ).rows[0] ?? { name: '' };
    expect(me.json<{ branches: { id: string; name: string }[] }>().branches).toEqual([
      { id: fx.branch, name: branchName, code: 'LK' },
    ]);
    const { permissions } = me.json<{ permissions: string[] }>();
    expect(permissions).toContain('refunds.record_payment');
    expect(permissions).not.toContain('refunds.approve_head_office');
  });

  it('reads the session from the per-surface cookie', async () => {
    const manager = await fx.user('store_manager');
    const { verify } = await signIn(manager.email);
    const me = await h.get('/v1/auth/session', {
      cookie: `__Host-skipa_store=${tokenOf(verify)}`,
      'x-skipa-client': 'store/1.0.0',
    });
    expect(me.statusCode).toBe(200);
    // The exit app's cookie name does not carry a store session.
    const wrongApp = await h.get('/v1/auth/session', {
      cookie: `__Host-skipa_store=${tokenOf(verify)}`,
      'x-skipa-client': 'exit/1.0.0',
    });
    expect(wrongApp.statusCode).toBe(401);
  });

  it('gives an unknown email the same answer and sends nothing', async () => {
    const email = `nobody.${randomBytes(3).toString('hex')}@test.skipa`;
    const { request, verify, message } = await signIn(email);
    expect(request.statusCode).toBe(201);
    expect(request.json<{ destinationMasked: string }>().destinationMasked).toMatch(/^n\*\*\*@/);
    expect(message).toBeUndefined();
    expect(verify.json()).toMatchObject({ error: { code: 'AUTH-002' } });
  });

  it('sends nothing when the app does not match the role', async () => {
    const manager = await fx.user('store_manager');
    const { message } = await signIn(manager.email, { app: 'admin' });
    expect(message).toBeUndefined();
  });

  it('refuses a suspended user with AUTH-006', async () => {
    const suspended = await fx.user('store_manager', 'suspended');
    const { request } = await signIn(suspended.email);
    expect(request.statusCode).toBe(403);
    expect(request.json()).toMatchObject({ error: { code: 'AUTH-006' } });
  });

  it('ends the sessions of a user who is suspended later', async () => {
    const manager = await fx.user('store_manager');
    const { verify } = await signIn(manager.email);
    await h.sql.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [manager.id]);
    const me = await h.get('/v1/auth/session', bearer(tokenOf(verify)));
    expect(me.json()).toMatchObject({ error: { code: 'AUTH-006' } });
  });
});

describe('exit checkers (RB-06, AD-04)', () => {
  it('ac-RB-06: an exit session is bound to the branch and the device label is kept', async () => {
    const checker = await fx.user('exit_checker');
    const { verify, device } = await signIn(checker.email, {
      app: 'exit',
      exitDeviceLabel: 'Exit phone 1',
    });
    expect(verify.json()).toMatchObject({ surface: 'exit' });
    const token = tokenOf(verify);
    const { rows } = await h.sql.query<{ branch_id: string; exit_device_id: string | null }>(
      `SELECT branch_id, exit_device_id FROM sessions WHERE token_hash = $1`,
      [createHash('sha256').update(token).digest()],
    );
    expect(rows[0]?.branch_id).toBe(fx.branch);
    const exitDevice = await h.sql.query(
      `SELECT label, branch_id FROM exit_devices WHERE id = $1 AND device_id = $2`,
      [rows[0]?.exit_device_id, device.split('.')[0]],
    );
    expect(exitDevice.rows).toEqual([{ label: 'Exit phone 1', branch_id: fx.branch }]);
  });

  it('names an exit phone signed in with a blank label "Exit phone N" for its branch', async () => {
    const checker = await fx.user('exit_checker');
    const { rows: before } = await h.sql.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM exit_devices WHERE branch_id = $1`,
      [fx.branch],
    );
    const { device } = await signIn(checker.email, { app: 'exit', exitDeviceLabel: '   ' });
    const exitDevice = await h.sql.query(`SELECT label FROM exit_devices WHERE device_id = $1`, [
      device.split('.')[0],
    ]);
    expect(exitDevice.rows).toEqual([{ label: `Exit phone ${String((before[0]?.n ?? 0) + 1)}` }]);
  });

  it('ac-RB-06: hand-over ends the shift session', async () => {
    const checker = await fx.user('exit_checker');
    const { verify } = await signIn(checker.email, { app: 'exit' });
    const token = tokenOf(verify);
    const out = await h.post('/v1/auth/hand-over', undefined, bearer(token, 'exit'));
    expect(out.statusCode).toBe(204);
    const after = await h.get('/v1/auth/session', bearer(token, 'exit'));
    expect(after.statusCode).toBe(401);
    const { rows } = await h.sql.query(
      `SELECT revoked_reason FROM sessions WHERE token_hash = $1`,
      [createHash('sha256').update(token).digest()],
    );
    expect(rows).toEqual([{ revoked_reason: 'hand_over' }]);
  });

  it('allows hand-over only from exit sessions', async () => {
    const manager = await fx.user('store_manager');
    const { verify } = await signIn(manager.email);
    const res = await h.post('/v1/auth/hand-over', undefined, bearer(tokenOf(verify)));
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });

  it('times out after 12 hours idle', async () => {
    const checker = await fx.user('exit_checker');
    const { verify } = await signIn(checker.email, { app: 'exit' });
    h.clock.advance(12 * 3_600_000 + 1_000);
    try {
      const res = await h.get('/v1/auth/session', bearer(tokenOf(verify), 'exit'));
      expect(res.json()).toMatchObject({ error: { code: 'AUTH-001' } });
    } finally {
      h.clock.advance(-(12 * 3_600_000 + 1_000));
    }
  });
});

describe('sessions (SD-22)', () => {
  it('lists my active sessions and signs another one out', async () => {
    const manager = await fx.user('store_manager');
    const first = tokenOf((await signIn(manager.email)).verify);
    const second = tokenOf((await signIn(manager.email)).verify);
    const list = await h.get('/v1/auth/sessions', bearer(first));
    const sessions = list.json<{ id: string; current: boolean; surface: string }[]>();
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    const other = sessions.find((s) => !s.current);
    const revoke = await h.app.inject({
      method: 'DELETE',
      url: `/v1/auth/sessions/${other?.id ?? ''}`,
      headers: bearer(first),
    });
    expect(revoke.statusCode).toBe(204);
    expect((await h.get('/v1/auth/session', bearer(second))).statusCode).toBe(401);
    expect((await h.get('/v1/auth/session', bearer(first))).statusCode).toBe(200);
  });

  it("cannot sign out someone else's session", async () => {
    const a = tokenOf((await signIn((await fx.user('store_manager')).email)).verify);
    const b = tokenOf((await signIn((await fx.user('store_manager')).email)).verify);
    const bSessions = (await h.get('/v1/auth/sessions', bearer(b))).json<{ id: string }[]>();
    const res = await h.app.inject({
      method: 'DELETE',
      url: `/v1/auth/sessions/${bSessions[0]?.id ?? ''}`,
      headers: bearer(a),
    });
    expect(res.statusCode).toBe(404);
  });

  it('sign-out revokes the session and clears the cookie', async () => {
    const token = tokenOf((await signIn((await fx.user('store_manager')).email)).verify);
    const out = await h.post('/v1/auth/sign-out', undefined, bearer(token));
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await h.get('/v1/auth/session', bearer(token))).statusCode).toBe(401);
  });
});

describe('super admin (SA-01, NF-27, D-23)', () => {
  async function admin() {
    return fx.user('super_admin', 'active', null);
  }

  it('ac-SA-01: signs in by email to the admin app, 30-minute idle timeout', async () => {
    const tolu = await admin();
    const { verify, message } = await signIn(tolu.email, { app: 'admin' });
    expect(message?.subject).toBe('Your super admin sign-in code');
    expect(verify.json()).toMatchObject({ surface: 'admin', secondStepRequired: false });
    const token = tokenOf(verify);
    h.clock.advance(31 * 60_000);
    try {
      const res = await h.get('/v1/auth/session', bearer(token, 'admin'));
      expect(res.json()).toMatchObject({ error: { code: 'AUTH-001' } });
    } finally {
      h.clock.advance(-31 * 60_000);
    }
  });

  it('ac-NF-27: logs every sign-in and emails a notice for a new device only', async () => {
    const tolu = await admin();
    await signIn(tolu.email, { app: 'admin' });
    const notice = await h.lastMessage(tolu.email);
    expect(notice?.subject).toBe('New sign-in to Skipa super admin');
    const { rows } = await h.sql.query<{ new_device: boolean }>(
      `SELECT new_device FROM audit.admin_sign_ins WHERE user_id = $1`,
      [tolu.id],
    );
    expect(rows).toEqual([{ new_device: true }]);
  });

  it('ac-SA-01: with the flag on, nothing but the second step works until TOTP passes', async () => {
    // Leave the table as found: the seed test counts the flags it inserts.
    const { rowCount: inserted } = await h.sql.query(
      `INSERT INTO feature_flags (key, description, enabled)
       VALUES ('superadmin_second_step', 'test', true) ON CONFLICT (key) DO NOTHING`,
    );
    const { rows: before } = await h.sql.query<{ enabled: boolean }>(
      `SELECT enabled FROM feature_flags WHERE key = 'superadmin_second_step'`,
    );
    await h.sql.query(
      `UPDATE feature_flags SET enabled = true WHERE key = 'superadmin_second_step'`,
    );
    try {
      const tolu = await admin();
      const { verify } = await signIn(tolu.email, { app: 'admin' });
      expect(verify.json()).toMatchObject({ secondStepRequired: true });
      const token = tokenOf(verify);
      const blocked = await h.get('/v1/auth/sessions', bearer(token, 'admin'));
      expect(blocked.json()).toMatchObject({
        error: { code: 'AUTH-009', details: { reason: 'required' } },
      });
      expect((await h.get('/v1/auth/session', bearer(token, 'admin'))).json()).toMatchObject({
        organisationName: null,
        secondStep: 'pending',
        secondStepEnrolled: false,
      });

      const enrol = await h.post('/v1/auth/second-step/enrol', undefined, bearer(token, 'admin'));
      expect(enrol.statusCode).toBe(200);
      const { secretBase32, otpauthUrl } = enrol.json<{
        secretBase32: string;
        otpauthUrl: string;
      }>();
      expect(otpauthUrl).toContain(`secret=${secretBase32}`);

      const wrong = await h.post(
        '/v1/auth/second-step',
        { code: '000000' },
        bearer(token, 'admin'),
      );
      expect(wrong.json()).toMatchObject({
        error: { code: 'AUTH-009', details: { reason: 'wrong_code', attemptsLeft: 4 } },
      });

      const secret = base32Decode(secretBase32);
      const ok = await h.post(
        '/v1/auth/second-step',
        { code: totp(secret, h.clock.now()) },
        bearer(token, 'admin'),
      );
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({ token, surface: 'admin', secondStepRequired: false });
      expect((await h.get('/v1/auth/sessions', bearer(token, 'admin'))).statusCode).toBe(200);
      expect((await h.get('/v1/auth/session', bearer(token, 'admin'))).json()).toMatchObject({
        secondStep: 'passed',
        secondStepEnrolled: true,
      });
    } finally {
      if (inserted === 1)
        await h.sql.query(`DELETE FROM feature_flags WHERE key = 'superadmin_second_step'`);
      else
        await h.sql.query(
          `UPDATE feature_flags SET enabled = $1 WHERE key = 'superadmin_second_step'`,
          [before[0]?.enabled ?? false],
        );
    }
  });

  it('refuses enrolment while the flag is off', async () => {
    await h.sql.query(
      `UPDATE feature_flags SET enabled = false WHERE key = 'superadmin_second_step'`,
    );
    const tolu = await admin();
    const token = tokenOf((await signIn(tolu.email, { app: 'admin' })).verify);
    const res = await h.post('/v1/auth/second-step/enrol', undefined, bearer(token, 'admin'));
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-009', details: { reason: 'off' } } });
    expect((await h.get('/v1/auth/session', bearer(token, 'admin'))).json()).toMatchObject({
      secondStep: 'not_required',
    });
  });
});

describe('invites (RB-03, NF-28)', () => {
  async function invite(expiresInMs = 7 * 86_400_000) {
    const pending = await fx.user('exit_checker', 'pending');
    const inviter = await fx.user('store_manager');
    const token = randomBytes(32).toString('base64url');
    await h.sql.query(
      `INSERT INTO staff_invites (organisation_id, user_id, email, token_hash, expires_at, invited_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        fx.org,
        pending.id,
        pending.email,
        createHash('sha256').update(token).digest(),
        new Date(Date.now() + expiresInMs),
        inviter.id,
      ],
    );
    return { pending, token };
  }

  it('shows an invite before sign-in', async () => {
    const { pending, token } = await invite();
    const res = await h.get(`/v1/auth/invites/${token}`);
    expect(res.json()).toEqual({
      email: pending.email,
      role: 'exit_checker',
      organisationName: 'Org staff',
      status: 'pending',
    });
    expect((await h.get('/v1/auth/invites/nope')).statusCode).toBe(404);
  });

  it('ac-NF-28: the first sign-in with the invite activates the user; the link works once', async () => {
    const { pending, token } = await invite();
    // Without the invite a pending user gets no code.
    expect((await signIn(pending.email, { app: 'exit' })).message).toBeUndefined();

    const { verify } = await signIn(pending.email, { app: 'exit', inviteToken: token });
    expect(verify.statusCode).toBe(200);
    const { rows } = await h.sql.query<{ status: string; invite: string }>(
      `SELECT u.status, i.status AS invite FROM users u JOIN staff_invites i ON i.user_id = u.id
       WHERE u.id = $1`,
      [pending.id],
    );
    expect(rows).toEqual([{ status: 'active', invite: 'accepted' }]);
    const again = await signIn(pending.email, { app: 'exit', inviteToken: token });
    expect(again.request.json()).toMatchObject({ error: { code: 'AUTH-007' } });
    const event = await h.sql.query(
      `SELECT properties FROM analytics.events WHERE event_name = 'staff_invite_accepted' AND user_id = $1`,
      [pending.id],
    );
    expect(event.rows).toEqual([{ properties: { role: 'exit_checker', channel: 'email' } }]);
  });

  it('ac-NF-28: an invite expires after 7 days', async () => {
    const { pending, token } = await invite(-1_000);
    const res = await signIn(pending.email, { app: 'exit', inviteToken: token });
    expect(res.request.json()).toMatchObject({ error: { code: 'AUTH-007' } });
    expect((await h.get(`/v1/auth/invites/${token}`)).json()).toMatchObject({ status: 'expired' });
  });
});

function base32Decode(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
