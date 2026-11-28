// Delivery-report webhooks and the 60-second SMS failover (brief §10, AD §6.9; NT-05, NT-06).
import { randomBytes } from 'node:crypto';

import pino from 'pino';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ConsoleOutbox } from '../../../src/integrations/console-outbox.ts';
import { ConsoleEmail } from '../../../src/integrations/email/console.ts';
import { svixSign } from '../../../src/integrations/email/svix.ts';
import type { SmsProvider } from '../../../src/integrations/sms/types.ts';
import {
  createNotificationJobs,
  SMS_DELIVERY_WAIT_MS,
} from '../../../src/modules/notifications/jobs.ts';
import { PGBOSS_SCHEMA, Queue, type JobData } from '../../../src/platform/queue.ts';
import { identityHarness, WEBHOOK_SECRETS, type IdentityHarness } from '../identity/harness.ts';

let h: IdentityHarness;
let platformQueue: Queue;
beforeAll(async () => {
  h = await identityHarness();
  const { inject } = await import('vitest');
  platformQueue = Queue.sender(inject('db').platformUrl);
  await platformQueue.start();
  return () => platformQueue.stop();
});

beforeEach(async () => {
  await h.sql.query(`DELETE FROM ${PGBOSS_SCHEMA}.job`);
});

async function notification(provider: string, channel: 'sms' | 'email', status = 'sent') {
  const messageId = `msg_${randomBytes(6).toString('hex')}`;
  const { rows } = await h.sql.query<{ id: string }>(
    `INSERT INTO notifications (recipient_type, channel, template_key, priority, status, provider,
       provider_message_id, sent_at)
     VALUES ('user', $1, 'staff_code', 'critical', $2, $3, $4, now()) RETURNING id`,
    [channel, status, provider, messageId],
  );
  return { id: rows[0]?.id ?? '', messageId };
}

async function row(id: string) {
  const { rows } = await h.sql.query<{
    status: string;
    error_code: string | null;
    provider: string | null;
    delivered_at: Date | null;
  }>(`SELECT status, error_code, provider, delivered_at FROM notifications WHERE id = $1`, [id]);
  return rows[0];
}

function resend(event: object, options: { secret?: string; age?: number; id?: string } = {}) {
  const body = Buffer.from(JSON.stringify(event));
  const id = options.id ?? `msg_${randomBytes(4).toString('hex')}`;
  const ts = String(Math.floor(Date.now() / 1000) - (options.age ?? 0));
  const signature = svixSign(options.secret ?? WEBHOOK_SECRETS.resend, id, ts, body);
  return h.app.inject({
    method: 'POST',
    url: '/v1/webhooks/resend',
    headers: {
      'content-type': 'application/json',
      'svix-id': id,
      'svix-timestamp': ts,
      'svix-signature': `v1,${signature}`,
    },
    payload: body,
  });
}

function smsReport(
  provider: string,
  body: string,
  contentType: string,
  secret = WEBHOOK_SECRETS.sms,
) {
  return h.app.inject({
    method: 'POST',
    url: `/v1/webhooks/sms/${provider}?secret=${encodeURIComponent(secret)}`,
    headers: { 'content-type': contentType },
    payload: body,
  });
}

const at = (id: string, status: string) =>
  smsReport(
    'africastalking',
    new URLSearchParams({ id, status, phoneNumber: '+2348031234567' }).toString(),
    'application/x-www-form-urlencoded',
  );

describe('POST /v1/webhooks/resend', () => {
  it('marks an email delivered', async () => {
    const n = await notification('resend', 'email');
    const res = await resend({
      type: 'email.delivered',
      data: { email_id: n.messageId, to: ['a@b.ng'] },
    });
    expect(res.statusCode).toBe(200);
    expect(await row(n.id)).toMatchObject({ status: 'delivered' });
  });

  it('refuses a bad signature or a stale timestamp and changes nothing', async () => {
    const n = await notification('resend', 'email');
    const event = { type: 'email.delivered', data: { email_id: n.messageId } };
    const forged = await resend(event, { secret: `whsec_${randomBytes(24).toString('base64')}` });
    expect(forged.statusCode).toBe(401);
    const stale = await resend(event, { age: 6 * 60 });
    expect(stale.statusCode).toBe(401);
    const unsigned = await h.app.inject({
      method: 'POST',
      url: '/v1/webhooks/resend',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(event),
    });
    expect(unsigned.statusCode).toBe(401);
    expect(await row(n.id)).toMatchObject({ status: 'sent' });
  });

  it('does not need X-Skipa-Client (provider calls are not app calls)', async () => {
    const res = await resend({ type: 'email.sent', data: { email_id: 'x' } });
    expect(res.statusCode).toBe(200);
  });

  it('records a hard bounce (NOTIF-005) and never emails that address again', async () => {
    const address = `bounce.${randomBytes(3).toString('hex')}@example.ng`;
    const n = await notification('resend', 'email');
    await resend({
      type: 'email.bounced',
      data: { email_id: n.messageId, to: [address.toUpperCase()], bounce: { type: 'Permanent' } },
    });
    expect(await row(n.id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-005' });

    // The next email to that address is not sent.
    const outbox = new ConsoleOutbox(false);
    const id = await h.db.withPlatformTx((tx) =>
      h.modules.notifications.sendEmail(tx, {
        to: address,
        destinationMasked: 'b***@example.ng',
        templateKey: 'staff_code',
        params: { code: '123456' },
        recipient: { type: 'user', id: null },
        priority: 'critical',
      }),
    );
    const { rows } = await h.sql.query<{ data: JobData<'notifications.send_email'> }>(
      `SELECT data FROM ${PGBOSS_SCHEMA}.job WHERE name = 'notifications.send_email'`,
    );
    const queued = rows[0];
    if (!queued) throw new Error('no send_email job');
    const jobs = jobsFor({ email: new ConsoleEmail(outbox) });
    await jobs['notifications.send_email']({ data: queued.data, retryCount: 0, retryLimit: 5 });
    expect(outbox.messages).toEqual([]);
    expect(await row(id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-005' });
  });

  it('suppresses on a complaint but not on a soft bounce', async () => {
    const soft = `soft.${randomBytes(3).toString('hex')}@example.ng`;
    const spam = `spam.${randomBytes(3).toString('hex')}@example.ng`;
    await resend({
      type: 'email.bounced',
      data: { email_id: 'm1', to: [soft], bounce: { type: 'Transient' } },
    });
    await resend({ type: 'email.complained', data: { email_id: 'm2', to: [spam] } });
    const { rows } = await h.sql.query<{ email_hmac: Buffer; reason: string }>(
      `SELECT email_hmac, reason FROM email_suppressions WHERE email_hmac = ANY($1)`,
      [[h.crypto.lookupKey('email', soft), h.crypto.lookupKey('email', spam)]],
    );
    expect(rows.map((r) => r.reason)).toEqual(['complaint']);
  });

  it('accepts events for unknown messages without failing', async () => {
    const res = await resend({ type: 'email.delivered', data: { email_id: 'not-ours' } });
    expect(res.statusCode).toBe(200);
  });
});

describe('POST /v1/webhooks/sms/{provider}', () => {
  it('refuses a wrong secret and unknown providers', async () => {
    const n = await notification('africastalking', 'sms');
    const wrong = await smsReport(
      'africastalking',
      new URLSearchParams({ id: n.messageId, status: 'Success' }).toString(),
      'application/x-www-form-urlencoded',
      'nope',
    );
    expect(wrong.statusCode).toBe(401);
    expect((await smsReport('twilio', 'x', 'text/plain')).statusCode).toBe(404);
    expect(await row(n.id)).toMatchObject({ status: 'sent' });
  });

  it("marks delivered from an Africa's Talking report", async () => {
    const n = await notification('africastalking', 'sms');
    expect((await at(n.messageId, 'Success')).statusCode).toBe(200);
    const r = await row(n.id);
    expect(r?.status).toBe('delivered');
    expect(r?.delivered_at).not.toBeNull();
  });

  it('ignores interim statuses', async () => {
    const n = await notification('africastalking', 'sms');
    await at(n.messageId, 'Buffered');
    expect(await row(n.id)).toMatchObject({ status: 'sent' });
  });

  it('records a failed Termii report as NOTIF-002', async () => {
    const n = await notification('termii', 'sms', 'fallback_sent');
    const res = await smsReport(
      'termii',
      JSON.stringify({ message_id: n.messageId, status: 'Message Failed' }),
      'application/json',
    );
    expect(res.statusCode).toBe(200);
    expect(await row(n.id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-002' });
  });

  it('never logs the phone number from a report', async () => {
    const n = await notification('africastalking', 'sms');
    await at(n.messageId, 'Failed');
    expect(JSON.stringify(h.logs)).not.toContain('8031234567');
  });
});

describe('60-second failover for code SMS (AD §6.9)', () => {
  function provider(name: string, outbox: ConsoleOutbox, id: string): SmsProvider {
    return {
      name,
      send: (m) => {
        outbox.push({ channel: 'sms', to: m.to, text: `${name}: ${m.text}` });
        return Promise.resolve({ provider: name, providerMessageId: id });
      },
    };
  }

  async function sentCode() {
    const outbox = new ConsoleOutbox(false);
    const atId = `ATX_${randomBytes(4).toString('hex')}`;
    const jobs = jobsFor({
      sms: {
        primary: provider('africastalking', outbox, atId),
        failover: provider('termii', outbox, `T_${randomBytes(4).toString('hex')}`),
      },
    });
    const id = await h.db.withPlatformTx((tx) =>
      h.modules.notifications.sendSms(tx, {
        to: '+2348031234567',
        destinationMasked: '+234 803 *** 4567',
        templateKey: 'shopper_code',
        params: { code: '482913' },
        recipient: { type: 'guest', id: null },
      }),
    );
    const send = await job('notifications.send_sms');
    await jobs['notifications.send_sms']({ data: send.data, retryCount: 0, retryLimit: 3 });
    return { id, atId, outbox, jobs };
  }

  async function job(name: string) {
    const { rows } = await h.sql.query<{
      data: JobData<'notifications.send_sms'>;
      start_after: Date;
    }>(
      `SELECT data, start_after FROM ${PGBOSS_SCHEMA}.job WHERE name = $1 ORDER BY created_on DESC`,
      [name],
    );
    if (!rows[0]) throw new Error(`no ${name} job`);
    return rows[0];
  }

  it('schedules a delivery check 60 s after the primary send', async () => {
    const before = Date.now();
    await sentCode();
    const check = await job('notifications.sms_delivery_check');
    const delay = check.start_after.getTime() - before;
    expect(delay).toBeGreaterThanOrEqual(SMS_DELIVERY_WAIT_MS - 1_000);
    expect(delay).toBeLessThan(SMS_DELIVERY_WAIT_MS + 5_000);
  });

  it('resends through Termii when no report arrived (NOTIF-003)', async () => {
    const { id, outbox, jobs } = await sentCode();
    const check = await job('notifications.sms_delivery_check');
    await jobs['notifications.sms_delivery_check']({
      data: check.data,
      retryCount: 0,
      retryLimit: 3,
    });
    expect(outbox.messages.map((m) => m.text.split(':')[0])).toEqual(['africastalking', 'termii']);
    expect(await row(id)).toMatchObject({ status: 'fallback_sent', provider: 'termii' });
  });

  it('resends when the primary reported a failure', async () => {
    const { id, atId, outbox, jobs } = await sentCode();
    await at(atId, 'Rejected');
    expect(await row(id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-002' });
    const check = await job('notifications.sms_delivery_check');
    await jobs['notifications.sms_delivery_check']({
      data: check.data,
      retryCount: 0,
      retryLimit: 3,
    });
    expect(outbox.messages).toHaveLength(2);
    expect(await row(id)).toMatchObject({
      status: 'fallback_sent',
      provider: 'termii',
      error_code: null,
    });
  });

  it('does nothing when the code was delivered', async () => {
    const { id, atId, outbox, jobs } = await sentCode();
    await at(atId, 'Success');
    const check = await job('notifications.sms_delivery_check');
    await jobs['notifications.sms_delivery_check']({
      data: check.data,
      retryCount: 0,
      retryLimit: 3,
    });
    expect(outbox.messages).toHaveLength(1);
    expect(await row(id)).toMatchObject({ status: 'delivered', provider: 'africastalking' });
  });
});

function jobsFor(overrides: Partial<Parameters<typeof createNotificationJobs>[0]>) {
  const outbox = new ConsoleOutbox(false);
  return createNotificationJobs({
    db: h.db,
    queue: platformQueue,
    crypto: h.crypto,
    logger: pino({ level: 'silent' }),
    sms: {
      primary: {
        name: 'console',
        send: () => Promise.resolve({ provider: 'console', providerMessageId: null }),
      },
    },
    email: new ConsoleEmail(outbox),
    emailBudget: { dailyLimit: 100, monthlyLimit: 3_000, dailyReserve: 40 },
    smsAllowlist: [],
    ...overrides,
  });
}
