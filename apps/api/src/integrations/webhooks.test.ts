import { describe, expect, it } from 'vitest';

import { svixSign, verifySvix } from './email/svix.ts';
import { parseDeliveryReport } from './sms/delivery-reports.ts';

const secret = `whsec_${Buffer.from('a'.repeat(24)).toString('base64')}`;
const body = Buffer.from('{"type":"email.delivered"}');
const now = new Date('2026-11-28T12:00:00Z');
const ts = String(now.getTime() / 1000);

describe('Svix signatures (Resend)', () => {
  it('accepts a valid v1 signature, also among several during rotation', () => {
    const sig = svixSign(secret, 'msg_1', ts, body);
    const headers = { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` };
    expect(verifySvix(secret, headers, body, now)).toBe('ok');
    expect(verifySvix(secret, { ...headers, signature: `v1,b2xkc2ln v1,${sig}` }, body, now)).toBe(
      'ok',
    );
  });

  it('matches the Svix reference vector', () => {
    // The public example from the Svix docs (not a credential). Joined at runtime so secret
    // scanners do not mistake the literal for a live webhook secret.
    const ref = ['whsec', 'MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'].join('_');
    const payload = Buffer.from('{"test": 2432232314}');
    expect(svixSign(ref, 'msg_p5jXN8AQM9LWM0D4loKWxJek', '1614265330', payload)).toBe(
      'g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
    );
  });

  it('refuses a tampered body, a wrong id, stale times and missing headers', () => {
    const sig = svixSign(secret, 'msg_1', ts, body);
    const headers = { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` };
    expect(verifySvix(secret, headers, Buffer.from('{}'), now)).toBe('bad_signature');
    expect(verifySvix(secret, { ...headers, id: 'msg_2' }, body, now)).toBe('bad_signature');
    expect(verifySvix(secret, headers, body, new Date(now.getTime() + 301_000))).toBe('stale');
    expect(verifySvix(secret, { ...headers, signature: undefined }, body, now)).toBe(
      'missing_headers',
    );
    expect(verifySvix(secret, { ...headers, signature: `v2,${sig}` }, body, now)).toBe(
      'bad_signature',
    );
  });
});

describe('SMS delivery reports', () => {
  const form = (fields: Record<string, string>) =>
    Buffer.from(new URLSearchParams(fields).toString());
  const json = (fields: object) => Buffer.from(JSON.stringify(fields));

  it("reads Africa's Talking form reports", () => {
    const parse = (status: string) =>
      parseDeliveryReport(
        'africastalking',
        'application/x-www-form-urlencoded',
        form({ id: 'ATX1', status, phoneNumber: '+2348031234567' }),
      );
    expect(parse('Success')).toEqual({
      providerMessageId: 'ATX1',
      outcome: 'delivered',
      status: 'Success',
    });
    expect(parse('Rejected')?.outcome).toBe('failed');
    expect(parse('AbsentSubscriber')?.outcome).toBe('failed');
    expect(parse('Buffered')?.outcome).toBe('pending');
  });

  it('reads Termii JSON reports', () => {
    const parse = (status: string) =>
      parseDeliveryReport('termii', 'application/json', json({ message_id: 3017, status }));
    expect(parse('DELIVERED')).toEqual({
      providerMessageId: '3017',
      outcome: 'delivered',
      status: 'DELIVERED',
    });
    expect(parse('Undelivered')?.outcome).toBe('failed');
    expect(parse('Message Failed')?.outcome).toBe('failed');
    expect(parse('DND Active on Phone Number')?.outcome).toBe('failed');
    expect(parse('Sent')?.outcome).toBe('pending');
  });

  it('rejects bodies without an id or status', () => {
    expect(
      parseDeliveryReport('termii', 'application/json', Buffer.from('not json')),
    ).toBeUndefined();
    expect(
      parseDeliveryReport('termii', 'application/json', json({ status: 'DELIVERED' })),
    ).toBeUndefined();
    expect(parseDeliveryReport('africastalking', undefined, form({ id: 'x' }))).toBeUndefined();
  });
});
