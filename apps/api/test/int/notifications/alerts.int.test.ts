// Alert centre, Telegram and staff preferences (PRD 9, 14.4, NT-03, NT-04, AD-05, AD §6.9):
// platform alerts go to the Skipa team's Telegram (critical again every 30 minutes, medium and low
// in a daily digest) and by email when Telegram fails; stores and the super admin list and
// acknowledge alerts; staff switch non-critical alerts off; templates get new versions; the 21:30
// summary tells each manager their branches' day.
import { randomBytes } from 'node:crypto';

import { watDate } from '@skipa/domain/time';
import pino from 'pino';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ConsoleOutbox } from '../../../src/integrations/console-outbox.ts';
import { ConsoleEmail } from '../../../src/integrations/email/console.ts';
import { ConsoleSms } from '../../../src/integrations/sms/console.ts';
import { ConsoleTelegram } from '../../../src/integrations/telegram.ts';
import { createNotificationJobs } from '../../../src/modules/notifications/jobs.ts';
import type { NewAlert } from '../../../src/modules/notifications/repo.ts';
import { PiiCrypto } from '../../../src/platform/crypto.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const outbox = new ConsoleOutbox(false);
const telegram = new ConsoleTelegram(outbox);
let jobs: ReturnType<typeof createNotificationJobs>;
const fx = { org: '', lk: '', ik: '', manager: '', headOffice: '', admin: '', otherOrg: '' };
let ho: Record<string, string>;
let manager: Record<string, string>;
let admin: Record<string, string>;
let otherHo: Record<string, string>;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const raise = (alert: Partial<NewAlert> & { dedupeKey: string }) =>
  h.db.withPlatformTx((tx) =>
    h.modules.notifications.raiseNewAlertIn(tx, {
      scope: 'platform',
      organisationId: null,
      branchId: null,
      severity: 'high',
      code: 'PAY-010',
      title: 'Amount mismatch',
      body: 'details',
      linkPath: '/errors/PAY-010',
      ...alert,
    }),
  );

const alertRow = (key: string) =>
  one<{
    id: string;
    status: string;
    telegram_status: string | null;
    telegram_sent_at: Date | null;
    email_fallback_sent: boolean;
  }>(
    `SELECT id, status, telegram_status, telegram_sent_at, email_fallback_sent
       FROM alerts WHERE dedupe_key = $1 ORDER BY first_seen_at DESC LIMIT 1`,
    [key],
  );

const telegramJobs = async (alertId: string) =>
  (
    await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'notifications.send_telegram'
         AND data->>'alertId' = $1`,
      [alertId],
    )
  ).n;

const send = (alertId: string, retryCount = 0) =>
  jobs['notifications.send_telegram']({ data: { alertId }, retryCount, retryLimit: 3 });

beforeAll(async () => {
  h = await identityHarness();
  const key = () => randomBytes(32).toString('base64');
  jobs = createNotificationJobs({
    db: h.db,
    queue: h.queue,
    crypto: new PiiCrypto(key(), key()),
    logger: pino({ level: 'silent' }),
    sms: { primary: new ConsoleSms(outbox) },
    email: new ConsoleEmail(outbox),
    emailBudget: { dailyLimit: 100, monthlyLimit: 3000, dailyReserve: 40 },
    smsAllowlist: [],
    telegram,
    platformAlertEmail: 'alerts@skipa.test',
    adminAppUrl: 'https://admin.skipa.test',
    now: h.clock.now,
  });
  const f = await staffFixture(h.sql, `alerts-${tag}`);
  fx.org = f.org;
  fx.lk = f.branch;
  fx.ik = (
    await one<{ id: string }>(
      `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
       VALUES ($1, 'IK', 'Ikeja', '1 Street', 'Ikeja', 'live') RETURNING id`,
      [f.org],
    )
  ).id;
  fx.manager = (await f.user('store_manager')).id; // assigned to LK
  fx.headOffice = (await f.user('head_office_admin')).id;
  fx.admin = (await f.user('super_admin', 'active', null)).id;
  ho = (await staffSession(h.sql, fx.headOffice)).headers;
  manager = (await staffSession(h.sql, fx.manager)).headers;
  admin = (await staffSession(h.sql, fx.admin, 'admin')).headers;
  const other = await staffFixture(h.sql, `alerts-other-${tag}`);
  fx.otherOrg = other.org;
  otherHo = (await staffSession(h.sql, (await other.user('head_office_admin')).id)).headers;
});

beforeEach(() => {
  telegram.failNext = 0;
});

describe('Telegram for the Skipa team (AD-05)', () => {
  it('a new high platform alert goes to Telegram once, with the store and a link', async () => {
    await h.sql.query(`UPDATE organisations SET name = $2 WHERE id = $1`, [
      fx.org,
      `Harbour Grocers ${tag}`,
    ]);
    const key = `tg-high-${tag}`;
    expect(await raise({ dedupeKey: key, organisationId: fx.org })).toBe(true);
    expect(await raise({ dedupeKey: key, organisationId: fx.org })).toBe(false);
    const alert = await alertRow(key);
    expect(await telegramJobs(alert.id)).toBe(1);

    await send(alert.id);
    expect(outbox.last('alerts')?.text).toBe(
      `🟠 HIGH PAY-010 · Amount mismatch · Harbour Grocers ${tag} · 1 event · https://admin.skipa.test/errors/PAY-010`,
    );
    expect(await alertRow(key)).toMatchObject({ telegram_status: 'sent' });

    // Store alerts and medium platform alerts do not go at once.
    await raise({ dedupeKey: `tg-medium-${tag}`, severity: 'medium' });
    await raise({
      dedupeKey: `tg-store-${tag}`,
      scope: 'organisation',
      organisationId: fx.org,
      severity: 'store',
      title: 'Store-only alert',
    });
    expect(await telegramJobs((await alertRow(`tg-medium-${tag}`)).id)).toBe(0);
    expect(await telegramJobs((await alertRow(`tg-store-${tag}`)).id)).toBe(0);
  });

  it('after the last failed retry the alert is emailed instead (NOTIF-006)', async () => {
    const key = `tg-fail-${tag}`;
    await raise({ dedupeKey: key, severity: 'critical', code: 'PAY-001', title: 'Paystack down' });
    const alert = await alertRow(key);
    telegram.failNext = 2;
    await expect(send(alert.id, 0)).rejects.toThrow('simulated');
    await send(alert.id, 3);
    expect(await alertRow(key)).toMatchObject({
      telegram_status: 'failed',
      email_fallback_sent: true,
    });
    const email = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE template_key = 'platform_alert'
         AND related_id = $1 AND priority = 'critical'`,
      [alert.id],
    );
    expect(email.n).toBe(1);
  });

  it('critical alerts go again every 30 minutes while open; medium ones wait for the digest', async () => {
    const key = `tg-renotify-${tag}`;
    await raise({ dedupeKey: key, severity: 'critical', code: 'EXIT-004', title: 'Phone offline' });
    const alert = await alertRow(key);
    await send(alert.id);
    await h.sql.query(`DELETE FROM pgboss.job WHERE name = 'notifications.send_telegram'`);
    await jobs['alerts.renotify']();
    expect(await telegramJobs(alert.id)).toBe(0);
    h.clock.advance(31 * 60_000);
    await jobs['alerts.renotify']();
    expect(await telegramJobs(alert.id)).toBe(1);

    await raise({
      dedupeKey: `digest-${tag}`,
      severity: 'low',
      code: 'NOTIF-003',
      title: 'SMS failover used',
    });
    await jobs['alerts.digest']();
    const digest = outbox.last('alerts')?.text ?? '';
    expect(digest).toMatch(/^Daily digest · \d+ alerts?\n/);
    expect(digest).toContain('⚪ LOW NOTIF-003 · SMS failover used');
  });

  it('one "receipt emails held" alert while the daily limit holds receipts, closed once it stops', async () => {
    const held = (daysAgo: number) =>
      h.sql.query(
        `INSERT INTO notifications (recipient_type, channel, template_key, priority, status,
           error_code, created_at)
         VALUES ('guest', 'email', 'receipt', 'bulk', 'held_quota', 'NOTIF-004', $1)`,
        [new Date(h.clock.now().getTime() - daysAgo * 86_400_000)],
      );
    for (const d of [1, 2, 3]) await held(d);
    await jobs['alerts.digest']();
    await jobs['alerts.digest']();
    const open = await h.sql.query<{ status: string; occurrences: number }>(
      `SELECT status, occurrences FROM alerts WHERE dedupe_key = 'email-budget'`,
    );
    expect(open.rows).toEqual([{ status: 'open', occurrences: 2 }]);
    // No more held receipts in the last week: the alert closes.
    await h.sql.query(
      `DELETE FROM notifications WHERE template_key = 'receipt' AND error_code = 'NOTIF-004'`,
    );
    await jobs['alerts.digest']();
    expect(await alertRow('email-budget')).toMatchObject({ status: 'resolved' });
  });
});

describe('alert centre (PRD 9, 14.4)', () => {
  it('stores see their own alerts, a manager only their branches; acknowledge once', async () => {
    const lk = `store-lk-${tag}`;
    const ik = `store-ik-${tag}`;
    const wide = `store-wide-${tag}`;
    await raise({
      dedupeKey: lk,
      scope: 'branch',
      organisationId: fx.org,
      branchId: fx.lk,
      severity: 'store',
      code: 'EXIT-006',
      title: 'Mismatch LK',
    });
    await raise({
      dedupeKey: ik,
      scope: 'branch',
      organisationId: fx.org,
      branchId: fx.ik,
      severity: 'store',
      code: 'EXIT-006',
      title: 'Mismatch IK',
    });
    await raise({
      dedupeKey: wide,
      scope: 'organisation',
      organisationId: fx.org,
      severity: 'store',
      code: 'PAY-021',
      title: 'Refund needs head office',
    });

    type Page = {
      data: { id: string; title: string; status: string }[];
      nextCursor: string | null;
    };
    const titles = async (headers: Record<string, string>, query = '') =>
      (await h.get(`/v1/store/alerts${query}`, headers)).json<Page>().data.map((a) => a.title);
    expect(await titles(ho)).toEqual(
      expect.arrayContaining(['Mismatch LK', 'Mismatch IK', 'Refund needs head office']),
    );
    const mine = await titles(manager);
    expect(mine).toEqual(expect.arrayContaining(['Mismatch LK', 'Refund needs head office']));
    expect(mine).not.toContain('Mismatch IK');
    expect(await titles(manager)).not.toContain('Amount mismatch'); // platform alerts never
    expect((await titles(otherHo)).some((t) => t.startsWith('Mismatch'))).toBe(false);

    const ikAlert = await alertRow(ik);
    const ack = (id: string, headers: Record<string, string>) =>
      h.post(`/v1/store/alerts/${id}/acknowledge`, {}, headers);
    expect((await ack(ikAlert.id, manager)).statusCode).toBe(404);
    expect((await ack(ikAlert.id, ho)).statusCode).toBe(204);
    expect((await ack(ikAlert.id, ho)).statusCode).toBe(204);
    expect((await alertRow(ik)).status).toBe('acknowledged');
    expect(await titles(ho, '?status=open')).not.toContain('Mismatch IK');
    expect(await titles(ho, '?status=acknowledged')).toContain('Mismatch IK');
    await h.db.withPlatformTx((tx) => h.modules.notifications.resolveAlertIn(tx, lk));
    expect((await ack((await alertRow(lk)).id, ho)).statusCode).toBe(409);
    expect((await h.get('/v1/store/alerts?status=everything', ho)).statusCode).toBe(400);
  });

  it('the super admin lists platform alerts and acknowledges them', async () => {
    const res = await h.get('/v1/admin/alerts', admin);
    expect(res.statusCode).toBe(200);
    const data = res.json<{ data: { id: string; code: string }[] }>().data;
    const alert = await alertRow(`tg-high-${tag}`);
    expect(data.some((a) => a.id === alert.id)).toBe(true);
    expect((await h.post(`/v1/admin/alerts/${alert.id}/acknowledge`, {}, admin)).statusCode).toBe(
      204,
    );
    // Acknowledged: no more Telegram for it.
    await send(alert.id);
    expect((await h.get('/v1/admin/alerts', ho)).statusCode).toBe(403);
    const storeAlert = await alertRow(`store-wide-${tag}`);
    expect(
      (await h.post(`/v1/admin/alerts/${storeAlert.id}/acknowledge`, {}, admin)).statusCode,
    ).toBe(404);
  });
});

describe('preferences (NT-04)', () => {
  it('lists every kind, keeps critical ones on, and hides what a person switched off', async () => {
    const prefs = (await h.get('/v1/me/notification-preferences', manager)).json<
      { alertKey: string; inApp: boolean; email: boolean; critical: boolean }[]
    >();
    expect(prefs.find((p) => p.alertKey === 'pos_failing')).toEqual({
      alertKey: 'pos_failing',
      inApp: true,
      email: true,
      critical: true,
    });
    // All on by default; exit phone offline is on the dashboard only, never by email.
    expect(prefs.every((p) => p.inApp && p.email === (p.alertKey !== 'exit_offline'))).toBe(true);

    const put = (body: unknown) => h.put('/v1/me/notification-preferences', body, manager);
    expect(
      (await put([{ alertKey: 'pos_failing', inApp: true, email: false, critical: true }]))
        .statusCode,
    ).toBe(409);
    expect(
      (await put([{ alertKey: 'nonsense', inApp: true, email: true, critical: false }])).statusCode,
    ).toBe(400);
    // The settings screen sends every row back as it got it: exit_offline with email off is fine.
    expect((await put(prefs)).statusCode).toBe(200);
    expect(
      (await put([{ alertKey: 'exit_offline', inApp: false, email: false, critical: true }]))
        .statusCode,
    ).toBe(409);
    const saved = await put([
      { alertKey: 'refund_head_office', inApp: false, email: false, critical: false },
      { alertKey: 'daily_summary', inApp: true, email: false, critical: false },
    ]);
    expect(saved.statusCode).toBe(200);
    expect(
      saved
        .json<{ alertKey: string; inApp: boolean }[]>()
        .find((p) => p.alertKey === 'refund_head_office'),
    ).toMatchObject({ inApp: false });

    // The store-wide "refund needs head office" alert is now hidden for this manager only.
    const mine = (await h.get('/v1/store/alerts', manager)).json<{ data: { title: string }[] }>();
    expect(mine.data.map((a) => a.title)).not.toContain('Refund needs head office');
    const theirs = (await h.get('/v1/store/alerts', ho)).json<{ data: { title: string }[] }>();
    expect(theirs.data.map((a) => a.title)).toContain('Refund needs head office');

    // An alert email of a kind switched off is not sent; a critical one always is.
    const email = (templateKey: string) =>
      h.db.withPlatformTx((tx) =>
        h.modules.notifications.sendAlertEmail(tx, {
          to: 'manager@skipa.test',
          destinationMasked: 'm***@skipa.test',
          templateKey,
          priority: 'normal',
          params: {
            name: 'M',
            title: 'T',
            detail: 'D',
            link: 'L',
            receiptNumber: 'R',
            amount: '₦1',
            branchName: 'B',
            threshold: '₦2',
            reason: 'r',
          },
          recipient: { type: 'user', id: fx.manager },
        }),
      );
    expect(await email('refund_head_office')).toBeNull();
    expect(await email('pos_posting_failing')).not.toBeNull();
  });
});

describe('templates (NT-03)', () => {
  it('saves a new version, activates it, and rejects unknown placeholders', async () => {
    const list = await h.get('/v1/admin/templates', admin);
    expect(list.statusCode).toBe(200);
    const builtIn = list
      .json<{ key: string; channel: string; version: number; active: boolean }[]>()
      .find((t) => t.key === 'ticket_late' && t.channel === 'email');
    expect(builtIn).toMatchObject({
      version: 1,
      active: true,
      updatedAt: null,
      updatedByName: null,
    });

    const save = (body: unknown, path = 'ticket_late/email') =>
      h.put(`/v1/admin/templates/${path}`, body, admin);
    expect((await save({ subject: 'Late {{nope}}', body: 'x' })).statusCode).toBe(400);
    expect((await save({ subject: 'x', body: 'y' }, 'no_such/email')).statusCode).toBe(404);
    const v2 = await save({
      subject: 'Ticket {{ticketNumber}} is waiting',
      body: 'Hello {{name}}, ticket {{ticketNumber}} has had no reply.',
      activate: true,
    });
    expect(v2.statusCode).toBe(200);
    expect(v2.json()).toMatchObject({
      key: 'ticket_late',
      channel: 'email',
      version: 2,
      active: true,
      updatedAt: expect.any(String) as string,
      updatedByName: expect.any(String) as string,
    });
    const after = (await h.get('/v1/admin/templates', admin))
      .json<{ key: string; channel: string; version: number; active: boolean }[]>()
      .filter((t) => t.key === 'ticket_late' && t.channel === 'email');
    expect(after.map((t) => [t.version, t.active])).toEqual([
      [2, true],
      [1, false],
    ]);
    expect((await save({ subject: 's', body: 'b' })).json()).toMatchObject({
      version: 3,
      active: false,
    });
    const audit = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'notifications.template_save'
         AND actor_id = $1`,
      [fx.admin],
    );
    expect(audit.n).toBe(2);
    // Leave the built-in active for other tests.
    await h.sql.query(`DELETE FROM notification_templates WHERE key = 'ticket_late'`);
  });
});

describe('daily summary (AD §6.9)', () => {
  it('tells each manager their branches and head office every branch; skips switched off', async () => {
    const device = (
      await one<{ id: string }>(
        `INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`,
      )
    ).id;
    const now = h.clock.now();
    for (const [branch, n] of [
      [fx.lk, 1],
      [fx.ik, 2],
    ] as const)
      await h.sql.query(
        `INSERT INTO orders (organisation_id, branch_id, device_id, order_number, status, item_count,
           total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
         VALUES ($1, $2, $3, $4, 'paid', 1, 150000, 0, 0, $4, $5)`,
        [fx.org, branch, device, `SUM-${tag}-${String(n)}`, now],
      );
    const sent = await h.modules.summary.send(fx.org, watDate(now));
    // Head office gets one; the manager switched daily_summary email off above.
    expect(sent).toBe(1);
    const rows = await h.sql.query<{ recipient_id: string }>(
      `SELECT recipient_id FROM notifications WHERE template_key = 'daily_summary'
         AND organisation_id = $1`,
      [fx.org],
    );
    expect(rows.rows.map((r) => r.recipient_id)).toEqual([fx.headOffice]);
    // SD-Email "daily": totals for every branch, the HTML part and the switch-off link (NT-04).
    const { email } = await one<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [
      fx.headOffice,
    ]);
    const message = await h.lastMessage(email);
    expect(message?.subject).toMatch(/^Today at .+ · ₦3,000 through Skipa$/);
    expect(message?.text).toContain('Sales: ₦3,000 (2 receipts)');
    expect(message?.text).toContain('/settings?tab=notifications');
    expect(message?.html).toContain('₦3,000 through Skipa today');
    expect(message?.html).toContain('By branch');
    expect(message?.sender?.name).toMatch(/^Skipa for /);
    expect(message?.sender?.local).toBe('reports');
    expect(message?.headers?.['List-Unsubscribe']).toMatch(/\/settings\?tab=notifications>$/);

    await h.sql.query(`DELETE FROM pgboss.job WHERE name = 'notifications.daily_summary'`);
    await h.modules.summary.schedule();
    const queued = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'notifications.daily_summary'
         AND data->>'organisationId' = $1`,
      [fx.org],
    );
    expect(queued.n).toBe(1);
  });
});
