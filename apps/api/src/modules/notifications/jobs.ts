// Worker side of notifications: notifications.send_sms and notifications.send_email (brief §8).
//
// Each send runs inside one platform transaction that holds the notification row lock, so two
// deliveries of the same job cannot both send. If the commit fails after the provider accepted the
// message, the retry is deduplicated by the provider idempotency key (email) or, for SMS, may send
// a second copy of the same code, which is harmless.
import { addWatDays, parseWatDate, startOfWatDay, watDate } from '@skipa/domain/time';

import { ProviderError } from '../../integrations/http.ts';
import type { EmailProvider } from '../../integrations/email/types.ts';
import type { SmsProvider } from '../../integrations/sms/types.ts';
import type { PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer, JobData } from '../../platform/queue.ts';
import * as repo from './repo.ts';
import { sealContext, type SealedMessage } from './service.ts';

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
  now?: () => Date;
}

const DONE = new Set(['sent', 'delivered', 'fallback_sent', 'failed']);
/** How long a code SMS may go without a delivery report before the failover resends it. */
export const SMS_DELIVERY_WAIT_MS = 60_000;
const HOUR_MS = 3_600_000;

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

  return {
    'notifications.send_sms': sendSms,
    'notifications.send_email': sendEmail,
    'notifications.sms_delivery_check': smsDeliveryCheck,
  } as const;
}
