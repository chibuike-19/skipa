// Notifications and the pg-boss queue against a real database (brief §8, AD §6.9).
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import pg from 'pg';
import { PgBoss } from 'pg-boss';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';

import { ConsoleOutbox } from '../../../src/integrations/console-outbox.ts';
import { ConsoleEmail } from '../../../src/integrations/email/console.ts';
import type { EmailProvider } from '../../../src/integrations/email/types.ts';
import { ProviderError } from '../../../src/integrations/http.ts';
import { ConsoleSms } from '../../../src/integrations/sms/console.ts';
import type { SmsProvider } from '../../../src/integrations/sms/types.ts';
import {
  createNotificationJobs,
  type NotificationJobDeps,
} from '../../../src/modules/notifications/jobs.ts';
import { NotificationsService } from '../../../src/modules/notifications/service.ts';
import { PiiCrypto } from '../../../src/platform/crypto.ts';
import { Database } from '../../../src/platform/db.ts';
import { PGBOSS_SCHEMA, Queue, type JobData } from '../../../src/platform/queue.ts';
import { registerHandlers } from '../../../src/platform/worker-runtime.ts';

const key = () => randomBytes(32).toString('base64');
const crypto = new PiiCrypto(key(), key());
const silent = pino({ level: 'silent' });

let db: Database;
let appQueue: Queue;
let platformQueue: Queue;
let client: pg.Client;
let service: NotificationsService;

beforeAll(async () => {
  const urls = inject('db');
  db = new Database({ appUrl: urls.appUrl, platformUrl: urls.platformUrl, poolMax: 4 });
  // The API enqueues as skipa_app; the worker re-enqueues held mail as skipa_platform.
  appQueue = Queue.sender(urls.appUrl);
  platformQueue = Queue.sender(urls.platformUrl);
  await appQueue.start();
  await platformQueue.start();
  client = new pg.Client({ connectionString: urls.platformUrl });
  await client.connect();
  service = new NotificationsService({ queue: appQueue, crypto });
});

afterAll(async () => {
  await appQueue.stop();
  await platformQueue.stop();
  await client.end();
  await db.close();
});

beforeEach(async () => {
  await client.query(`DELETE FROM ${PGBOSS_SCHEMA}.job`);
  await client.query('DELETE FROM notifications');
});

const phone = '+2348031234567';

function smsInput(code = '482913') {
  return {
    to: phone,
    destinationMasked: '+234 803 *** 4567',
    templateKey: 'shopper_code' as const,
    params: { code },
    recipient: { type: 'guest' as const, id: null },
  };
}

function emailInput(priority: 'critical' | 'normal' | 'bulk', code = '123456') {
  return {
    to: 'manager.lk@adunni.test',
    destinationMasked: 'm***@adunni.test',
    templateKey: 'staff_code' as const,
    params: { code },
    recipient: { type: 'user' as const, id: null },
    priority,
  };
}

interface JobRow {
  id: string;
  name: string;
  data: JobData<'notifications.send_sms'>;
  priority: number;
  start_after: Date;
  state: string;
}

async function jobs(name?: string): Promise<JobRow[]> {
  const { rows } = await client.query<JobRow>(
    `SELECT id, name, data, priority, start_after, state FROM ${PGBOSS_SCHEMA}.job
     WHERE ($1::text IS NULL OR name = $1) ORDER BY created_on`,
    [name ?? null],
  );
  return rows;
}

async function notification(id: string) {
  const { rows } = await client.query<{
    status: string;
    provider: string | null;
    error_code: string | null;
    template_key: string;
    template_version: number;
    destination_masked: string;
    priority: string;
  }>(
    `SELECT status, provider, error_code, template_key, template_version, destination_masked, priority
     FROM notifications WHERE id = $1`,
    [id],
  );
  return rows[0];
}

function deps(overrides: Partial<NotificationJobDeps> = {}): NotificationJobDeps {
  const outbox = new ConsoleOutbox(false);
  return {
    db,
    queue: platformQueue,
    crypto,
    logger: silent,
    sms: { primary: new ConsoleSms(outbox) },
    email: new ConsoleEmail(outbox),
    emailBudget: { dailyLimit: 100, monthlyLimit: 3_000, dailyReserve: 40 },
    smsAllowlist: [],
    ...overrides,
  };
}

const attempt = <T>(data: T, retryCount = 0, retryLimit = 3) => ({ data, retryCount, retryLimit });

describe('enqueue', () => {
  it('creates the notification and its job in the caller transaction, as skipa_app', async () => {
    const id = await db.withScopedTx({ organisationIds: [] }, (tx) =>
      service.sendSms(tx, smsInput()),
    );
    expect(await notification(id)).toMatchObject({
      status: 'queued',
      template_key: 'shopper_code',
      template_version: 1,
      destination_masked: '+234 803 *** 4567',
      priority: 'critical',
    });
    const [job] = await jobs('notifications.send_sms');
    expect(job?.data.notificationId).toBe(id);
    expect(job?.priority).toBe(10);
    expect(job?.data.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('creates neither when the transaction rolls back', async () => {
    await expect(
      db.withScopedTx({ organisationIds: [] }, async (tx) => {
        await service.sendSms(tx, smsInput());
        throw new Error('caller failed');
      }),
    ).rejects.toThrow('caller failed');
    expect(await jobs()).toEqual([]);
    const { rows } = await client.query('SELECT 1 FROM notifications');
    expect(rows).toEqual([]);
  });

  it('never stores the phone number or the code in clear', async () => {
    await db.withPlatformTx((tx) => service.sendSms(tx, smsInput('482913')));
    const raw = JSON.stringify(await jobs());
    expect(raw).not.toContain('482913');
    expect(raw).not.toContain('8031234567');
    const { rows } = await client.query('SELECT row_to_json(n)::text AS t FROM notifications n');
    expect(JSON.stringify(rows)).not.toContain('8031234567');
  });

  it('refuses SMS outside +234', async () => {
    await expect(
      db.withPlatformTx((tx) => service.sendSms(tx, { ...smsInput(), to: '+447700900123' })),
    ).rejects.toThrow('+234');
  });

  it('uses an active template version from the database over the built-in one', async () => {
    await client.query(
      `INSERT INTO notification_templates (key, channel, version, body, active)
       VALUES ('shopper_code', 'sms', 2, 'Skipa code: {{code}}', true)`,
    );
    try {
      const outbox = new ConsoleOutbox(false);
      const id = await db.withPlatformTx((tx) => service.sendSms(tx, smsInput('111222')));
      const [job] = await jobs();
      if (!job) throw new Error('no job');
      await createNotificationJobs(deps({ sms: { primary: new ConsoleSms(outbox) } }))[
        'notifications.send_sms'
      ](attempt(job.data));
      expect(outbox.last()?.text).toBe('Skipa code: 111222');
      expect((await notification(id))?.template_version).toBe(2);
    } finally {
      await client.query(`DELETE FROM notification_templates WHERE key = 'shopper_code'`);
    }
  });
});

describe('notifications.send_sms', () => {
  async function queued(code = '482913') {
    const id = await db.withPlatformTx((tx) => service.sendSms(tx, smsInput(code)));
    const [job] = await jobs('notifications.send_sms');
    if (!job) throw new Error('no job');
    return { id, data: job.data };
  }

  const failing = (retryable: boolean): SmsProvider => ({
    name: 'africastalking',
    send: () => Promise.reject(new ProviderError('africastalking', 'HTTP 503', retryable, 503)),
  });

  it('sends the rendered code once', async () => {
    const outbox = new ConsoleOutbox(false);
    const handlers = createNotificationJobs(deps({ sms: { primary: new ConsoleSms(outbox) } }));
    const { id, data } = await queued('482913');
    await handlers['notifications.send_sms'](attempt(data));
    await handlers['notifications.send_sms'](attempt(data)); // duplicate delivery
    expect(outbox.messages).toHaveLength(1);
    expect(outbox.last(phone)?.text).toContain('482913');
    expect(await notification(id)).toMatchObject({ status: 'sent', provider: 'console' });
  });

  it('fails over to the second provider (NOTIF-003)', async () => {
    const outbox = new ConsoleOutbox(false);
    const termii: SmsProvider = { name: 'termii', send: (m) => new ConsoleSms(outbox).send(m) };
    const handlers = createNotificationJobs(
      deps({ sms: { primary: failing(true), failover: termii } }),
    );
    const { id, data } = await queued();
    await handlers['notifications.send_sms'](attempt(data));
    expect(await notification(id)).toMatchObject({ status: 'sent', provider: 'console' });
    expect(outbox.messages).toHaveLength(1);
  });

  it('throws for a retry while attempts remain, and records NOTIF-002 on the last', async () => {
    const handlers = createNotificationJobs(
      deps({ sms: { primary: failing(true), failover: failing(true) } }),
    );
    const { id, data } = await queued();
    await expect(handlers['notifications.send_sms'](attempt(data, 0, 3))).rejects.toThrow(
      'HTTP 503',
    );
    expect((await notification(id))?.status).toBe('queued');
    await handlers['notifications.send_sms'](attempt(data, 3, 3));
    expect(await notification(id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-002' });
  });

  it('does not retry a permanent failure', async () => {
    const handlers = createNotificationJobs(deps({ sms: { primary: failing(false) } }));
    const { id, data } = await queued();
    await handlers['notifications.send_sms'](attempt(data, 0, 3));
    expect(await notification(id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-002' });
  });

  it('sends only to allow-listed numbers when an allow-list is set (staging)', async () => {
    const outbox = new ConsoleOutbox(false);
    const handlers = createNotificationJobs(
      deps({ sms: { primary: new ConsoleSms(outbox) }, smsAllowlist: ['+2348000000001'] }),
    );
    const { id, data } = await queued();
    await handlers['notifications.send_sms'](attempt(data));
    expect(outbox.messages).toEqual([]);
    expect(await notification(id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-002' });
  });
});

describe('notifications.send_email budget guard (AD-14)', () => {
  // A fixed time: 10:00 WAT on 28 Nov 2026.
  const now = () => new Date('2026-11-28T09:00:00Z');

  async function sentToday(n: number) {
    await client.query(
      `INSERT INTO notifications (recipient_type, channel, template_key, priority, status, sent_at)
       SELECT 'user', 'email', 'staff_code', 'critical', 'sent', $1
       FROM generate_series(1, $2)`,
      [new Date('2026-11-28T08:00:00Z'), n],
    );
  }

  async function queuedEmail(priority: 'critical' | 'normal' | 'bulk') {
    const id = await db.withPlatformTx((tx) => service.sendEmail(tx, emailInput(priority)));
    const [job] = await jobs('notifications.send_email');
    if (!job) throw new Error('no job');
    return { id, data: job.data };
  }

  it('sends normal mail while the day is under limit minus reserve', async () => {
    await sentToday(59);
    const outbox = new ConsoleOutbox(false);
    const handlers = createNotificationJobs(deps({ email: new ConsoleEmail(outbox), now }));
    const { id, data } = await queuedEmail('normal');
    await handlers['notifications.send_email'](attempt(data));
    expect((await notification(id))?.status).toBe('sent');
    expect(outbox.last()?.subject).toBe('Your Skipa sign-in code');
  });

  it('holds bulk mail at the reserve and re-queues it for 06:00 WAT (NOTIF-004)', async () => {
    await sentToday(60);
    const outbox = new ConsoleOutbox(false);
    const handlers = createNotificationJobs(deps({ email: new ConsoleEmail(outbox), now }));
    const { id, data } = await queuedEmail('bulk');
    await client.query(`DELETE FROM ${PGBOSS_SCHEMA}.job`);
    await handlers['notifications.send_email'](attempt(data));
    expect(outbox.messages).toEqual([]);
    expect(await notification(id)).toMatchObject({ status: 'held_quota', error_code: 'NOTIF-004' });
    const [requeued] = await jobs('notifications.send_email');
    expect(requeued?.data.notificationId).toBe(id);
    expect(requeued?.start_after.toISOString()).toBe('2026-11-29T05:00:00.000Z');

    // At release time, with budget back, the held mail goes out.
    await client.query(`DELETE FROM notifications WHERE status = 'sent'`);
    if (!requeued) throw new Error('no job');
    await handlers['notifications.send_email'](attempt(requeued.data));
    expect((await notification(id))?.status).toBe('sent');
  });

  it('lets critical mail use the reserve', async () => {
    await sentToday(90);
    const outbox = new ConsoleOutbox(false);
    const handlers = createNotificationJobs(deps({ email: new ConsoleEmail(outbox), now }));
    const { id, data } = await queuedEmail('critical');
    await handlers['notifications.send_email'](attempt(data));
    expect((await notification(id))?.status).toBe('sent');
  });

  it('records NOTIF-005 when the provider refuses for good', async () => {
    const refusing: EmailProvider = {
      name: 'resend',
      send: () => Promise.reject(new ProviderError('resend', 'HTTP 422', false, 422)),
    };
    const handlers = createNotificationJobs(deps({ email: refusing, now }));
    const { id, data } = await queuedEmail('critical');
    await handlers['notifications.send_email'](attempt(data));
    expect(await notification(id)).toMatchObject({ status: 'failed', error_code: 'NOTIF-005' });
  });
});

describe('worker', () => {
  it('picks up a job enqueued by the API and sends it', async () => {
    const urls = inject('db');
    const boss = new PgBoss({
      connectionString: urls.platformUrl,
      schema: PGBOSS_SCHEMA,
      migrate: false,
      createSchema: false,
      supervise: false,
      schedule: false,
      registerInstance: false,
    });
    await boss.start();
    const outbox = new ConsoleOutbox(false);
    try {
      await registerHandlers(
        boss,
        silent,
        createNotificationJobs(deps({ sms: { primary: new ConsoleSms(outbox) } })),
        { 'notifications.send_sms': { pollingIntervalSeconds: 0.5 } },
      );
      const id = await db.withScopedTx({ organisationIds: [] }, (tx) =>
        service.sendSms(tx, smsInput('765432')),
      );
      const end = Date.now() + 10_000;
      while ((await notification(id))?.status !== 'sent' && Date.now() < end) await sleep(100);
      expect((await notification(id))?.status).toBe('sent');
      expect(outbox.last(phone)?.text).toContain('765432');
    } finally {
      await boss.stop({ graceful: false });
    }
  });
});
