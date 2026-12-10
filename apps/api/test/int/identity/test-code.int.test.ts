// OTP_TEST_CODE on staging: the seeded accounts (.test emails, +234 809 999 0xxx phones) sign in
// with the secret test code and nothing is sent to them; everyone else gets a real code.
import { randomBytes, randomInt } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { identityHarness, staffFixture, type IdentityHarness } from './harness.ts';

const TEST_CODE = '482913';
let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
beforeAll(async () => {
  h = await identityHarness({ testCode: TEST_CODE });
  fx = await staffFixture(h.sql, 'test-code');
});

async function request(destination: string, purpose: string, client: string) {
  const device = await h.device(client);
  const headers = { 'x-skipa-device': device, 'x-skipa-client': client };
  const res = await h.post(
    '/v1/auth/otp',
    {
      destination,
      purpose,
      ...(purpose === 'staff_sign_in' && { surface: 'store' }),
    },
    headers,
  );
  expect(res.statusCode).toBe(201);
  const { challengeId } = res.json<{ challengeId: string }>();
  const verify = (code: string) => h.post('/v1/auth/otp/verify', { challengeId, code }, headers);
  return { verify };
}

describe('OTP_TEST_CODE (staging test accounts)', () => {
  it('signs a seeded .test staff email in with the test code and sends nothing', async () => {
    const { id } = await fx.user('head_office_admin');
    const email = `femi.${randomBytes(3).toString('hex')}@adunni.test`;
    await h.sql.query('UPDATE users SET email = $1 WHERE id = $2', [email, id]);

    const { verify } = await request(email, 'staff_sign_in', 'store/1.0.0');
    expect(await h.lastMessage(email)).toBeUndefined();
    expect(h.logs.some((l) => l.event === 'otp.test_code')).toBe(true);
    const res = await verify(TEST_CODE);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ surface: 'store' });
  });

  it('signs a seeded shopper number in with the test code', async () => {
    const phone = `+2348099990${String(randomInt(100, 999))}`;
    const { verify } = await request(phone, 'shopper_register', 'shopper/1.0.0');
    expect(await h.lastMessage(phone)).toBeUndefined();
    expect((await verify(TEST_CODE)).statusCode).toBe(200);
  });

  it('gives every other address a real code, which the test code does not open', async () => {
    const { email } = await fx.user('head_office_admin');
    const { verify } = await request(email, 'staff_sign_in', 'store/1.0.0');
    const sent = /\b(\d{6})\b/.exec((await h.lastMessage(email))?.text ?? '')?.[1];
    expect(sent).toMatch(/^\d{6}$/);
    if (sent === TEST_CODE) return; // one in a million
    expect((await verify(TEST_CODE)).statusCode).not.toBe(200);
    expect((await verify(sent ?? '')).statusCode).toBe(200);
  });

  it('does not treat look-alike addresses as test accounts', async () => {
    const phone = `+2348099991${String(randomInt(100, 999))}`;
    const { verify } = await request(phone, 'shopper_register', 'shopper/1.0.0');
    expect(await h.lastMessage(phone)).toBeDefined();
    expect((await verify(TEST_CODE)).statusCode).not.toBe(200);
  });
});
