// Worker side of notifications: notifications.send_sms and notifications.send_email (brief §8).
//
// Each send runs inside one platform transaction that holds the notification row lock, so two
// deliveries of the same job cannot both send. If the commit fails after the provider accepted the
// message, the retry is deduplicated by the provider idempotency key (email) or, for SMS, may send
// a second copy of the same code, which is harmless.
import { CRITICAL_RENOTIFY_MS, telegramLine } from '@skipa/domain/notifications';
import { addWatDays, parseWatDate, startOfWatDay, watDate } from '@skipa/domain/time';

import { ProviderError } from '../../integrations/http.ts';
import type { EmailProvider } from '../../integrations/email/types.ts';
import type { SmsProvider } from '../../integrations/sms/types.ts';
import type { TelegramClient } from '../../integrations/telegram.ts';
import { maskEmail, type PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer, JobData } from '../../platform/queue.ts';
import * as repo from './repo.ts';
import { NotificationsService, sealContext, type SealedMessage } from './service.ts';

export interface JobAttemptInfo<T> {
  data: T;
  retryCount: number;
  retryLimit: number;
}

export interface EmailBudget {
  dailyLimit: number;
  monthlyLimit: number;
  /** Kept for critical messages (codes, invites, store critical alerts): AD-14. */
  dailyReserve: number;
}

export interface NotificationJobDeps {
  db: Database;
  queue: Enqueuer;
  crypto: PiiCrypto;
  logger: Logger;
  sms: { primary: SmsProvider; failover?: SmsProvider | undefined };
  email: EmailProvider;
  emailBudget: EmailBudget;
  /** Staging only: numbers SMS may go to (brief §15). Empty means no restriction. */
  smsAllowlist: readonly string[];
  /** The Skipa team's alert group (AD-05); without it alerts go to the fallback email. */
  telegram?: TelegramClient | undefined;
  /** Where platform alerts go when Telegram fails after its retries. */
  platformAlertEmail?: string | undefined;
  /** For links in alert messages. */
  adminAppUrl?: string | undefined;
  /** Public base URL of the email images (`<PUBLIC_API_URL>/email-assets`). */
  emailAssetsUrl?: string | undefined;
  now?: () => Date;
}

const DONE = new Set(['sent', 'delivered', 'fallback_sent', 'failed']);
/** How long a code SMS may go without a delivery report before the failover resends it. */
export const SMS_DELIVERY_WAIT_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Held receipt emails on this many days in a week: time to move off Resend's free plan (AD-14). */
const HELD_DAYS_TO_UPGRADE = 3;

/** 06:00 WAT after `now`: when held bulk email is released (AD §6.9). */
export function nextBudgetRelease(now: Date): Date {
  const today = watDate(now);
  const todaySix = new Date(startOfWatDay(today).getTime() + 6 * HOUR_MS);
  if (now < todaySix) return todaySix;
  return new Date(startOfWatDay(addWatDays(today, 1)).getTime() + 6 * HOUR_MS);
}

export function startOfWatMonth(now: Date): Date {
  return startOfWatDay(parseWatDate(`${watDate(now).slice(0, 7)}-01`));
}

export function createNotificationJobs(deps: NotificationJobDeps) {
  const now = deps.now ?? (() => new Date());
  const log = deps.logger;

  function unseal(data: { notificationId: string; sealed: string }): SealedMessage {
    const json = deps.crypto.decrypt(
      Buffer.from(data.sealed, 'base64'),
      sealContext(data.notificationId),
    );
    return JSON.parse(json) as SealedMessage;
  }

  async function claim(tx: Tx, id: string) {
    const row = await repo.findNotification(tx, id);
    if (!row) {
      log.warn({ event: 'notification.missing', notification_id: id }, 'notification not found');
      return undefined;
    }
    if (DONE.has(row.status)) return undefined;
    await repo.recordAttempt(tx, id);
    return row;
  }

  async function sendSms(job: JobAttemptInfo<JobData<'notifications.send_sms'>>) {
    const { notificationId } = job.data;
    const lastAttempt = job.retryCount >= job.retryLimit;
    await deps.db.withPlatformTx(async (tx) => {
      const row = await claim(tx, notificationId);
      if (!row) return;
      const message = unseal(job.data);

      if (deps.smsAllowlist.length > 0 && !deps.smsAllowlist.includes(message.to)) {
        await repo.markFailed(tx, notificationId, 'NOTIF-002');
        log.warn(
          { event: 'sms.not_allowlisted', code: 'NOTIF-002', notification_id: notificationId },
          'SMS destination is not on the staging allow-list',
        );
        return;
      }

      const sms = { to: message.to, text: message.text };
      let primaryError: unknown;
      try {
        const result = await deps.sms.primary.send(sms);
        await repo.markSent(tx, notificationId, { ...result, status: 'sent' });
        // No delivery report within 60 s (or a failed one) → resend through the failover.
        if (deps.sms.failover) {
          await deps.queue.enqueue(
            tx,
            'notifications.sms_delivery_check',
            { notificationId, sealed: job.data.sealed },
            {
              startAfter: new Date(now().getTime() + SMS_DELIVERY_WAIT_MS),
              singletonKey: notificationId,
            },
          );
        }
        log.info(
          { event: 'sms.sent', notification_id: notificationId, provider: result.provider },
          'SMS sent',
        );
        return;
      } catch (error) {
        primaryError = error;
      }

      if (deps.sms.failover) {
        try {
          const result = await deps.sms.failover.send(sms);
          await repo.markSent(tx, notificationId, { ...result, status: 'sent' });
          log.warn(
            {
              event: 'sms.failover',
              code: 'NOTIF-003',
              notification_id: notificationId,
              provider: result.provider,
              err: primaryError,
            },
            'SMS sent through the failover provider',
          );
          return;
        } catch (error) {
          log.warn(
            { event: 'sms.failover_failed', notification_id: notificationId, err: error },
            'failover SMS provider also failed',
          );
        }
      }

      const retryable = !(primaryError instanceof ProviderError) || primaryError.retryable;
      if (retryable && !lastAttempt) throw primaryError;
      await repo.markFailed(tx, notificationId, 'NOTIF-002', deps.sms.primary.name);
      log.error(
        {
          event: 'sms.failed',
          code: 'NOTIF-002',
          notification_id: notificationId,
          err: primaryError,
        },
        'SMS delivery failed',
      );
    });
  }

  async function smsDeliveryCheck(
    job: JobAttemptInfo<JobData<'notifications.sms_delivery_check'>>,
  ) {
    const { notificationId } = job.data;
    const failover = deps.sms.failover;
    if (!failover) return;
    const lastAttempt = job.retryCount >= job.retryLimit;
    await deps.db.withPlatformTx(async (tx) => {
      const row = await repo.findNotification(tx, notificationId);
      // Delivered, or already resent: nothing to do.
      if (!row || row.status === 'delivered' || row.provider !== deps.sms.primary.name) return;
      if (row.status !== 'sent' && row.status !== 'failed') return;
      const message = unseal(job.data);
      try {
        const result = await failover.send({ to: message.to, text: message.text });
        await repo.markSent(tx, notificationId, { ...result, status: 'fallback_sent' });
        log.warn(
          {
            event: 'sms.failover',
            code: 'NOTIF-003',
            notification_id: notificationId,
            provider: result.provider,
            reason: row.status === 'failed' ? 'delivery_failed' : 'no_delivery_report',
          },
          'SMS resent through the failover provider',
        );
      } catch (error) {
        const retryable = !(error instanceof ProviderError) || error.retryable;
        if (retryable && !lastAttempt) throw error;
        await repo.markFailed(tx, notificationId, 'NOTIF-002', failover.name);
        log.error(
          { event: 'sms.failed', code: 'NOTIF-002', notification_id: notificationId, err: error },
          'SMS failover resend failed',
        );
      }
    });
  }

  async function sendEmail(job: JobAttemptInfo<JobData<'notifications.send_email'>>) {
    const { notificationId } = job.data;
    const lastAttempt = job.retryCount >= job.retryLimit;
    await deps.db.withPlatformTx(async (tx) => {
      // One budget check at a time, so two workers cannot both take the last slot.
      await repo.lockEmailBudget(tx);
      const row = await claim(tx, notificationId);
      if (!row) return;

      // Budget guard (AD-14). Critical mail may use the reserve; the provider enforces the hard cap.
      if (row.priority !== 'critical') {
        const at = now();
        const { dailyLimit, monthlyLimit, dailyReserve } = deps.emailBudget;
        const today = await repo.countEmailsSentSince(tx, startOfWatDay(watDate(at)));
        const month = await repo.countEmailsSentSince(tx, startOfWatMonth(at));
        if (today >= dailyLimit - dailyReserve || month >= monthlyLimit) {
          await repo.markHeld(tx, notificationId);
          const releaseAt = nextBudgetRelease(at);
          await deps.queue.enqueue(
            tx,
            'notifications.send_email',
            { notificationId, sealed: job.data.sealed },
            { startAfter: releaseAt },
          );
          log.warn(
            {
              event: 'email.held_quota',
              code: 'NOTIF-004',
              notification_id: notificationId,
              sent_today: today,
              sent_month: month,
              release_at: releaseAt.toISOString(),
            },
            'email held by the daily budget',
          );
          return;
        }
      }

      const message = unseal(job.data);
      // Bounced or complained before (Resend webhook): never send again (NOTIF-005).
      if (
        await repo.isEmailSuppressed(
          tx,
          deps.crypto.lookupKey('email', message.to.trim().toLowerCase()),
        )
      ) {
        await repo.markFailed(tx, notificationId, 'NOTIF-005');
        log.warn(
          { event: 'email.suppressed', code: 'NOTIF-005', notification_id: notificationId },
          'email address is suppressed',
        );
        return;
      }
      try {
        const result = await deps.email.send({
          to: message.to,
          subject: message.subject ?? '',
          text: message.text,
          html: message.html ?? null,
          ...(message.sender && { sender: message.sender }),
          ...(message.headers && { headers: message.headers }),
          idempotencyKey: notificationId,
        });
        await repo.markSent(tx, notificationId, { ...result, status: 'sent' });
        log.info(
          { event: 'email.sent', notification_id: notificationId, provider: result.provider },
          'email sent',
        );
      } catch (error) {
        const retryable = !(error instanceof ProviderError) || error.retryable;
        if (retryable && !lastAttempt) throw error;
        await repo.markFailed(tx, notificationId, 'NOTIF-005', deps.email.name);
        log.error(
          { event: 'email.failed', code: 'NOTIF-005', notification_id: notificationId, err: error },
          'email delivery failed',
        );
      }
    });
  }

  // ---- Telegram (AD-05, AD §6.9) -------------------------------------------------------------

  const enqueuer = new NotificationsService({
    queue: deps.queue,
    crypto: deps.crypto,
    ...(deps.emailAssetsUrl !== undefined && { emailAssetsUrl: deps.emailAssetsUrl }),
  });

  function link(path: string | null) {
    const base = (deps.adminAppUrl ?? 'https://admin.skipa.ng').replace(/\/$/, '');
    return path === null ? null : `${base}${path}`;
  }

  /** Telegram could not take it: the alert goes by email instead, if there is an address. */
  async function emailInstead(tx: Tx, alert: repo.AlertRow, text: string, reason: string) {
    const to = deps.platformAlertEmail;
    log.error(
      {
        event: 'telegram.failed',
        code: 'NOTIF-006',
        alert_id: alert.id,
        alert_code: alert.code,
        reason,
        email_fallback: to !== undefined,
      },
      'Telegram alert not delivered',
    );
    if (to === undefined) return;
    await enqueuer.sendEmail(tx, {
      to,
      destinationMasked: maskEmail(to),
      templateKey: 'platform_alert',
      priority: 'critical',
      params: { title: `${alert.code} · ${alert.title}`, text },
      extras: { severity: alert.severity },
      recipient: { type: 'platform_group', id: null },
      organisationId: alert.organisationId,
      related: { type: 'alert', id: alert.id },
    });
    await repo.markEmailFallback(tx, alert.id);
  }

  async function sendTelegram(job: JobAttemptInfo<JobData<'notifications.send_telegram'>>) {
    const lastAttempt = job.retryCount >= job.retryLimit;
    await deps.db.withPlatformTx(async (tx) => {
      const alert = await repo.alertById(tx, job.data.alertId);
      // Resolved or acknowledged since: nobody needs telling.
      if (alert?.status !== 'open') return;
      const text = telegramLine({
        severity: alert.severity,
        code: alert.code,
        title: alert.title,
        storeName: alert.storeName,
        occurrences: alert.occurrences,
        link: link(alert.linkPath),
      });
      if (!deps.telegram) {
        await repo.markTelegram(tx, alert.id, { status: 'not_applicable', at: null });
        await emailInstead(tx, alert, text, 'no Telegram bot configured');
        return;
      }
      try {
        await deps.telegram.send(text);
      } catch (error) {
        if (!lastAttempt) throw error;
        await repo.markTelegram(tx, alert.id, { status: 'failed', at: null });
        await emailInstead(tx, alert, text, error instanceof Error ? error.message : 'send failed');
        return;
      }
      await repo.markTelegram(tx, alert.id, { status: 'sent', at: now() });
      log.info(
        { event: 'telegram.sent', alert_id: alert.id, alert_code: alert.code },
        'Telegram alert sent',
      );
    });
  }

  /** alerts.renotify: open critical alerts go to Telegram again every 30 minutes. */
  async function renotify() {
    await deps.db.withPlatformTx(async (tx) => {
      for (const alertId of await repo.criticalToRenotify(
        tx,
        new Date(now().getTime() - CRITICAL_RENOTIFY_MS),
      ))
        await deps.queue.enqueue(
          tx,
          'notifications.send_telegram',
          { alertId },
          { singletonKey: alertId, singletonSeconds: 600, priority: 10 },
        );
    });
  }

  /**
   * alerts.digest (08:00 WAT): the last day's medium and low platform alerts in one Telegram
   * message. Also checks the email budget: receipts held on 3 days in a week raise an alert to
   * move to Resend Pro (AD-14).
   */
  async function digest() {
    const at = now();
    await deps.db.withPlatformTx(async (tx) => {
      const held = await repo.heldReceiptDays(tx, new Date(at.getTime() - 7 * DAY_MS));
      // One alert while the limit keeps holding receipts back; it closes once it no longer does.
      if (held < HELD_DAYS_TO_UPGRADE) await repo.resolveAlert(tx, 'email-budget', at);
      else
        await enqueuer.raiseAlertIn(
          tx,
          {
            scope: 'platform',
            organisationId: null,
            branchId: null,
            severity: 'high',
            code: 'NOTIF-004',
            title: `Receipt emails held by the daily limit on ${String(held)} days this week`,
            body: 'Resend Free allows 100 emails a day. Move to Resend Pro so receipts stop being held.',
            linkPath: '/config/notifications',
            dedupeKey: 'email-budget',
          },
          at,
        );

      const alerts = await repo.digestAlerts(tx, new Date(at.getTime() - DAY_MS));
      if (alerts.length === 0) return;
      const text = [
        `Daily digest · ${String(alerts.length)} alert${alerts.length === 1 ? '' : 's'}`,
        ...alerts.map((a) =>
          telegramLine({
            severity: a.severity,
            code: a.code,
            title: a.title,
            storeName: a.storeName,
            occurrences: a.occurrences,
            link: link(a.linkPath),
          }),
        ),
      ].join('\n');
      if (deps.telegram) await deps.telegram.send(text);
      else log.warn({ event: 'telegram.digest_skipped', alerts: alerts.length }, 'no Telegram bot');
    });
  }

  return {
    'notifications.send_sms': sendSms,
    'notifications.send_email': sendEmail,
    'notifications.sms_delivery_check': smsDeliveryCheck,
    'notifications.send_telegram': sendTelegram,
    'alerts.renotify': renotify,
    'alerts.digest': digest,
  } as const;
}
