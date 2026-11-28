// Delivery reports (brief §10, AD §6.9): Resend email events and SMS delivery reports update the
// notification they belong to. A failed code SMS from the primary provider is resent through the
// failover by notifications.sms_delivery_check; hard bounces and complaints suppress the address.
import { z } from 'zod';

import type { DeliveryReport, SmsProviderName } from '../../integrations/sms/delivery-reports.ts';
import type { PiiCrypto } from '../../platform/crypto.ts';
import type { Database } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

export const resendEventSchema = z.object({
  type: z.string(),
  created_at: z.string().optional(),
  data: z.object({
    email_id: z.string(),
    to: z.array(z.string()).optional(),
    bounce: z.object({ type: z.string().optional() }).optional(),
  }),
});
export type ResendEvent = z.infer<typeof resendEventSchema>;

export type ReportOutcome = 'updated' | 'unknown_message' | 'ignored';

export class DeliveryReports {
  private readonly db: Database;
  private readonly crypto: PiiCrypto;
  private readonly logger: Logger;
  private readonly primarySms: string;
  private readonly now: () => Date;

  constructor(deps: {
    db: Database;
    crypto: PiiCrypto;
    logger: Logger;
    /** Name of the primary SMS provider: its failures are resent through the failover. */
    primarySms: string;
    now?: () => Date;
  }) {
    this.db = deps.db;
    this.crypto = deps.crypto;
    this.logger = deps.logger;
    this.primarySms = deps.primarySms;
    this.now = deps.now ?? (() => new Date());
  }

  async sms(provider: SmsProviderName, report: DeliveryReport): Promise<ReportOutcome> {
    if (report.outcome === 'pending') return 'ignored';
    return this.db.withPlatformTx(async (tx) => {
      const row = await repo.lockByProviderMessage(tx, provider, report.providerMessageId);
      if (!row || row.channel !== 'sms') {
        this.logger.info(
          { event: 'sms.report_unknown', provider, status: report.status },
          'delivery report for an unknown message',
        );
        return 'unknown_message';
      }
      if (row.status === 'delivered') return 'ignored';
      if (report.outcome === 'delivered') {
        await repo.markDelivered(tx, row.id, this.now());
        return 'updated';
      }
      await repo.markFailed(tx, row.id, 'NOTIF-002', provider);
      const resend = provider === this.primarySms;
      this.logger[resend ? 'warn' : 'error'](
        {
          event: 'sms.delivery_failed',
          code: 'NOTIF-002',
          notification_id: row.id,
          provider,
          status: report.status,
          failover: resend,
        },
        resend ? 'SMS not delivered; the failover will resend it' : 'SMS not delivered',
      );
      return 'updated';
    });
  }

  async email(event: ResendEvent): Promise<ReportOutcome> {
    const kind = event.type;
    if (kind !== 'email.delivered' && kind !== 'email.bounced' && kind !== 'email.complained')
      return 'ignored';
    return this.db.withPlatformTx(async (tx) => {
      const to = event.data.to?.[0]?.trim().toLowerCase();
      // Suppress first: it applies even when the notification row is gone (retention).
      const permanent = kind === 'email.bounced' && event.data.bounce?.type === 'Permanent';
      if (to !== undefined && (permanent || kind === 'email.complained')) {
        await repo.suppressEmail(
          tx,
          this.crypto.lookupKey('email', to),
          kind === 'email.complained' ? 'complaint' : 'hard_bounce',
        );
      }
      const row = await repo.lockByProviderMessage(tx, 'resend', event.data.email_id);
      if (!row) return 'unknown_message';
      if (kind === 'email.delivered') {
        if (row.status !== 'delivered') await repo.markDelivered(tx, row.id, this.now());
      } else if (kind === 'email.bounced') {
        await repo.markFailed(tx, row.id, 'NOTIF-005', 'resend');
        this.logger.warn(
          {
            event: 'email.bounced',
            code: 'NOTIF-005',
            notification_id: row.id,
            permanent,
          },
          'email bounced',
        );
      } else {
        this.logger.warn(
          { event: 'email.complained', code: 'NOTIF-005', notification_id: row.id },
          'recipient marked the email as spam; address suppressed',
        );
      }
      return 'updated';
    });
  }
}
