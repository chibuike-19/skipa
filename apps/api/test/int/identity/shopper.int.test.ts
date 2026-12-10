// Shopper identity: devices, codes by SMS, registration with consent, "I've used Skipa before"
// (PRD SH-05–08, NF-11, NF-15; AD §6.3).
import { randomInt } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { DEVICE_REGISTRATIONS_PER_IP_HOUR } from '../../../src/modules/identity/routes.ts';
import { identityHarness, type IdentityHarness } from './harness.ts';

let h: IdentityHarness;
beforeAll(async () => {
  h = await identityHarness();
});

/** A fresh Nigerian mobile number per test, in local format. */
const newPhone = () => `0803${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
const e164 = (local: string) => `+234${local.slice(1)}`;
const dev = (token: string) => ({ 'x-skipa-device': token });

async function code(
  device: string,
  phone: string,
  purpose: 'shopper_register' | 'shopper_sign_in',
) {
  const res = await h.post('/v1/auth/otp', { destination: phone, purpose }, dev(device));
  expect(res.statusCode).toBe(201);
  const { challengeId } = res.json<{ challengeId: string }>();
  return { challengeId, code: await h.lastCode(e164(phone)) };
}

async function registered(phone = newPhone(), extra: Record<string, unknown> = {}) {
  const device = await h.device();
  const c = await code(device, phone, 'shopper_register');
  const verify = await h.post('/v1/auth/otp/verify', c, dev(device));
  const { token: registrationToken } = verify.json<{ token: string }>();
  const res = await h.post(
    '/v1/auth/register',
    {
      registrationToken,
      name: 'Ada Nwosu',
      privacyNoticeVersion: '2026-11',
      marketingConsent: false,
      ...extra,
    },
    dev(device),
  );
  return { device, phone, res };
}

describe('devices (SH-05)', () => {
  it('ac-SH-05: registers a device and returns a signed token', async () => {
    const res = await h.post('/v1/devices', { platform: 'web', appVersion: 'shopper@1.0.0' });
    expect(res.statusCode).toBe(201);
    const body = res.json<{ deviceId: string; deviceToken: string }>();
    expect(body.deviceToken.startsWith(`${body.deviceId}.`)).toBe(true);
  });

  it('lets a whole branch register from one address, then answers SYS-429', async () => {
    // A store's Wi-Fi or a carrier's shared address: one IP for every shopper.
    const ip = '198.51.100.77';
    const register = () =>
      h.app.inject({
        method: 'POST',
        url: '/v1/devices',
        remoteAddress: ip,
        headers: { 'x-skipa-client': 'shopper/1.0.0' },
        payload: { platform: 'web', appVersion: 'shopper@1.0.0' },
      });
    for (let i = 0; i < DEVICE_REGISTRATIONS_PER_IP_HOUR; i += 50) {
      const batch = await Promise.all(Array.from({ length: 50 }, register));
      expect(batch.map((r) => r.statusCode)).toEqual(Array(50).fill(201));
    }
    const over = await register();
    expect(over.statusCode).toBe(429);
    expect(over.json()).toMatchObject({ error: { code: 'SYS-429' } });
  });

  it('requires X-Skipa-Client on mutating requests (CSRF guard)', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/v1/devices',
      payload: { platform: 'web', appVersion: 'x' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'SYS-400' } });
  });

  it('refuses a code request without a valid device token', async () => {
    const res = await h.post(
      '/v1/auth/otp',
      { destination: newPhone(), purpose: 'shopper_sign_in' },
      dev('01934f2a-0000-7000-8000-000000000001.forged'),
    );
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-001' } });
  });
});

describe('registration (SH-06, SH-07, NF-15)', () => {
  it('ac-SH-06: code by SMS, then registration creates the shopper and a session', async () => {
    const { res, phone } = await registered();
    expect(res.statusCode).toBe(201);
    const session = res.json<{ token: string; surface: string; expiresAt: string }>();
    expect(session.surface).toBe('shopper');
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain('__Host-skipa_shopper=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');

    const me = await h.get('/v1/me', { cookie: `__Host-skipa_shopper=${session.token}` });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      name: 'Ada Nwosu',
      phoneMasked: `+234 803 *** ${phone.slice(-4)}`,
      email: null,
      avatar: 'tomi',
      emailReceipts: false,
      starsTotal: 0,
      marketingConsent: false,
    });
  });

  it('ac-SH-07: records privacy and marketing consent separately, marketing off unless ticked', async () => {
    const { res } = await registered(newPhone(), { marketingConsent: true });
    const me = await h.get('/v1/me', {
      authorization: `Bearer ${res.json<{ token: string }>().token}`,
    });
    const { id } = me.json<{ id: string }>();
    const { rows } = await h.sql.query<{ kind: string; granted: boolean; notice_version: string }>(
      `SELECT kind, granted, notice_version FROM pii.consents WHERE shopper_id = $1 ORDER BY kind`,
      [id],
    );
    expect(rows).toEqual([
      { kind: 'marketing', granted: true, notice_version: '2026-11' },
      { kind: 'privacy_notice', granted: true, notice_version: '2026-11' },
    ]);
  });

  it('stores the phone and email encrypted, with an HMAC for lookups', async () => {
    const phone = newPhone();
    const { res } = await registered(phone, { email: 'Ada@Mail.example', emailReceipts: true });
    const me = await h.get('/v1/me', {
      authorization: `Bearer ${res.json<{ token: string }>().token}`,
    });
    expect(me.json()).toMatchObject({ email: 'ada@mail.example', emailReceipts: true });
    const { rows } = await h.sql.query<{ row: string }>(
      `SELECT row_to_json(s)::text AS row FROM pii.shoppers s WHERE id = $1`,
      [me.json<{ id: string }>().id],
    );
    expect(rows[0]?.row).not.toContain(phone.slice(1));
    expect(rows[0]?.row).not.toContain('ada@mail.example');
  });

  it('signs in instead of creating a duplicate when the phone is already registered', async () => {
    const phone = newPhone();
    await registered(phone);
    const again = await registered(phone);
    expect(again.res.statusCode).toBe(201);
    const { rows } = await h.sql.query(`SELECT 1 FROM pii.shoppers WHERE phone_masked = $1`, [
      `+234 803 *** ${phone.slice(-4)}`,
    ]);
    expect(rows).toHaveLength(1);
  });

  it('clears the encrypted phone from the challenge once used', async () => {
    const device = await h.device();
    const c = await code(device, newPhone(), 'shopper_register');
    const before = await h.sql.query<{ destination_enc: Buffer | null }>(
      `SELECT destination_enc FROM otp_challenges WHERE id = $1`,
      [c.challengeId],
    );
    expect(before.rows[0]?.destination_enc).not.toBeNull();
    await h.post('/v1/auth/otp/verify', c, dev(device));
    const after = await h.sql.query<{ destination_enc: Buffer | null }>(
      `SELECT destination_enc FROM otp_challenges WHERE id = $1`,
      [c.challengeId],
    );
    expect(after.rows[0]?.destination_enc).toBeNull();
  });

  it('refuses a registration token from another device or after 15 minutes', async () => {
    const device = await h.device();
    const c = await code(device, newPhone(), 'shopper_register');
    const { token } = (await h.post('/v1/auth/otp/verify', c, dev(device))).json<{
      token: string;
    }>();
    const body = {
      registrationToken: token,
      name: 'Ada',
      privacyNoticeVersion: '2026-11',
      marketingConsent: false,
    };
    const other = await h.post('/v1/auth/register', body, dev(await h.device()));
    expect(other.json()).toMatchObject({ error: { code: 'AUTH-003' } });
    h.clock.advance(16 * 60_000);
    try {
      const late = await h.post('/v1/auth/register', body, dev(device));
      expect(late.json()).toMatchObject({ error: { code: 'AUTH-003' } });
    } finally {
      h.clock.advance(-16 * 60_000);
    }
  });

  it('emits registration_completed with no personal data', async () => {
    const { res } = await registered();
    const shopper = await h.get('/v1/me', {
      authorization: `Bearer ${res.json<{ token: string }>().token}`,
    });
    const { rows } = await h.sql.query<{ app: string; properties: object; row: string }>(
      `SELECT app, properties, row_to_json(e)::text AS row FROM analytics.events e
       WHERE event_name = 'registration_completed' AND shopper_id = $1`,
      [shopper.json<{ id: string }>().id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.app).toBe('shopper');
    expect(rows[0]?.properties).toEqual({ marketing_consent: false, email_given: false });
    expect(rows[0]?.row).not.toContain('Ada');
  });
});

describe('"I\'ve used Skipa before" (SH-08)', () => {
  it('ac-SH-08: signs a registered shopper in on a new device', async () => {
    const phone = newPhone();
    await registered(phone);
    const device = await h.device();
    const c = await code(device, phone, 'shopper_sign_in');
    const res = await h.post('/v1/auth/otp/verify', c, dev(device));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ surface: 'shopper' });
    expect(String(res.headers['set-cookie'])).toContain('__Host-skipa_shopper=');
    const me = await h.get('/v1/me', {
      authorization: `Bearer ${res.json<{ token: string }>().token}`,
    });
    expect(me.statusCode).toBe(200);
  });

  it('answers 404 after the code when no account has that phone', async () => {
    const device = await h.device();
    const c = await code(device, newPhone(), 'shopper_sign_in');
    const res = await h.post('/v1/auth/otp/verify', c, dev(device));
    expect(res.statusCode).toBe(404);
  });

  it('sends SMS only to +234 numbers', async () => {
    const res = await h.post(
      '/v1/auth/otp',
      { destination: '+447700900123', purpose: 'shopper_sign_in' },
      dev(await h.device()),
    );
    expect(res.statusCode).toBe(400);
  });
});

describe('codes (NF-11, AUTH-002/003/004)', () => {
  it('ac-NF-11: five wrong codes lock the number for 15 minutes', async () => {
    const device = await h.device();
    const phone = newPhone();
    const c = await code(device, phone, 'shopper_register');
    const wrong = c.code === '000000' ? '111111' : '000000';
    const codes: string[] = [];
    const left: (number | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await h.post(
        '/v1/auth/otp/verify',
        { challengeId: c.challengeId, code: wrong },
        dev(device),
      );
      const { error } = res.json<{
        error: { code: string; details?: { attemptsLeft?: number } };
      }>();
      codes.push(error.code);
      left.push(error.details?.attemptsLeft);
    }
    expect(codes).toEqual(['AUTH-002', 'AUTH-002', 'AUTH-002', 'AUTH-002', 'AUTH-004']);
    expect(left).toEqual([4, 3, 2, 1, undefined]);
    // Locked: the right code no longer works, and no new code is sent.
    const right = await h.post('/v1/auth/otp/verify', c, dev(device));
    expect(right.json()).toMatchObject({ error: { code: 'AUTH-004' } });
    const again = await h.post(
      '/v1/auth/otp',
      { destination: phone, purpose: 'shopper_register' },
      dev(device),
    );
    expect(again.statusCode).toBe(429);
    expect(again.json()).toMatchObject({ error: { code: 'AUTH-004' } });
  });

  it('ac-NF-11: allows 5 code sends per number per 15 minutes', async () => {
    const device = await h.device();
    const phone = newPhone();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await h.post(
        '/v1/auth/otp',
        { destination: phone, purpose: 'shopper_register' },
        dev(device),
      );
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it('ac-NF-11: allows 20 code requests per IP per hour', async () => {
    const device = await h.device();
    const ip = '10.200.0.1';
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      const res = await h.post(
        '/v1/auth/otp',
        { destination: newPhone(), purpose: 'shopper_register' },
        dev(device),
        ip,
      );
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 20).every((s) => s === 201)).toBe(true);
    expect(statuses[20]).toBe(429);
  });

  it('expires codes after 10 minutes and uses each once', async () => {
    const device = await h.device();
    const c = await code(device, newPhone(), 'shopper_register');
    h.clock.advance(11 * 60_000);
    try {
      const late = await h.post('/v1/auth/otp/verify', c, dev(device));
      expect(late.json()).toMatchObject({ error: { code: 'AUTH-003' } });
    } finally {
      h.clock.advance(-11 * 60_000);
    }
    const fresh = await code(device, newPhone(), 'shopper_register');
    expect((await h.post('/v1/auth/otp/verify', fresh, dev(device))).statusCode).toBe(200);
    const reuse = await h.post('/v1/auth/otp/verify', fresh, dev(device));
    expect(reuse.json()).toMatchObject({ error: { code: 'AUTH-003' } });
  });

  it('binds a challenge to the device that asked for it', async () => {
    const c = await code(await h.device(), newPhone(), 'shopper_register');
    const res = await h.post('/v1/auth/otp/verify', c, dev(await h.device()));
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-003' } });
  });

  it('never stores or logs the code or the phone number in clear', async () => {
    const device = await h.device();
    const phone = newPhone();
    const c = await code(device, phone, 'shopper_register');
    const { rows } = await h.sql.query<{ row: string }>(
      `SELECT row_to_json(o)::text AS row FROM otp_challenges o WHERE id = $1`,
      [c.challengeId],
    );
    expect(rows[0]?.row).not.toContain(c.code);
    expect(rows[0]?.row).not.toContain(phone.slice(1));
    const logs = JSON.stringify(h.logs);
    expect(logs).not.toContain(phone.slice(1));
  });
});

describe('profile (PATCH /v1/me)', () => {
  it('updates details and appends a consent record when marketing changes', async () => {
    const { res } = await registered();
    const auth = { authorization: `Bearer ${res.json<{ token: string }>().token}` };
    const patched = await h.app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: { ...auth, 'x-skipa-client': 'shopper/1.0.0' },
      payload: { avatar: 'mimi', marketingConsent: true, emailReceipts: true },
    });
    expect(patched.statusCode).toBe(200);
    // No email, so receipts by email stay off (SH-21).
    expect(patched.json()).toMatchObject({
      avatar: 'mimi',
      marketingConsent: true,
      emailReceipts: false,
    });
    const { rows } = await h.sql.query(
      `SELECT granted FROM pii.consents WHERE shopper_id = $1 AND kind = 'marketing'
       ORDER BY recorded_at, id`,
      [patched.json<{ id: string }>().id],
    );
    expect(rows).toEqual([{ granted: false }, { granted: true }]);
  });

  it('is for shopper sessions only', async () => {
    const res = await h.get('/v1/me', { 'x-skipa-device': await h.device() });
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-001' } });
  });
});
