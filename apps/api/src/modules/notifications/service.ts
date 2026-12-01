// Enqueue side of notifications (AD §6.9). Called by other modules inside their transaction:
// the notification row and its job exist only if the caller's change commits.
//
// The message is rendered now (the code or link exists only in the caller's memory) and travels
// to the worker sealed with AES-256-GCM in the job payload, bound to the notification id. Neither
// the notifications table nor the job table ever holds a phone number, email address or code in
// clear; finished jobs are deleted after an hour (platform/queue.ts).
import type { PiiCrypto } from '../../platform/crypto.ts';
import type { Tx } from '../../platform/db.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import * as repo from './repo.ts';
import { builtInTemplate, render, type Channel, type TemplateKey } from './templates.ts';

export interface SealedMessage {
  to: string;
  subject: string | null;
  text: string;
}

export interface MessageInput {
  /** E.164 phone for SMS, email address for email. */
  to: string;
  destinationMasked: string;
  templateKey: TemplateKey;
  params: Readonly<Record<string, string>>;
  recipient: { type: repo.RecipientType; id: string | null };
  organisationId?: string | null;
  related?: { type: string; id: string };
}

// pg-boss runs higher numbers first.
const JOB_PRIORITY: Record<repo.Priority, number> = { critical: 10, normal: 5, bulk: 0 };

export function sealContext(notificationId: string) {
  return `notification:${notificationId}`;
}

export class NotificationsService {
  private readonly queue: Enqueuer;
  private readonly crypto: PiiCrypto;

  constructor(deps: { queue: Enqueuer; crypto: PiiCrypto }) {
    this.queue = deps.queue;
    this.crypto = deps.crypto;
  }

  /** Raise (or count again) an alert for the alert centre, inside the caller's transaction. */
  async raiseAlertIn(tx: Tx, alert: repo.NewAlert, now = new Date()) {
    await repo.raiseAlert(tx, alert, now);
  }

  /** Raise an alert unless one with the same key is already open; true when this call raised it. */
  async raiseNewAlertIn(tx: Tx, alert: repo.NewAlert, now = new Date()) {
    return repo.raiseNewAlert(tx, alert, now);
  }

  async resolveAlertIn(tx: Tx, dedupeKey: string, now = new Date()) {
    await repo.resolveAlert(tx, dedupeKey, now);
  }

  /** SMS is for shopper sign-in and registration codes only (brief §2). */
  async sendSms(tx: Tx, input: MessageInput): Promise<string> {
    if (!input.to.startsWith('+234')) throw new Error('SMS goes only to +234 numbers');
    return this.enqueue(tx, 'sms', 'critical', input);
  }

  async sendEmail(tx: Tx, input: MessageInput & { priority: repo.Priority }): Promise<string> {
    return this.enqueue(tx, 'email', input.priority, input);
  }

  private async enqueue(
    tx: Tx,
    channel: Channel,
    priority: repo.Priority,
    input: MessageInput,
  ): Promise<string> {
    const template =
      (await repo.activeTemplate(tx, input.templateKey, channel)) ??
      builtInTemplate(input.templateKey, channel);
    if (!template) throw new Error(`no ${channel} template ${input.templateKey}`);
    const message: SealedMessage = {
      to: input.to,
      subject: template.subject === null ? null : render(template.subject, input.params),
      text: render(template.body, input.params),
    };
    const id = await repo.insertNotification(tx, {
      organisationId: input.organisationId ?? null,
      recipientType: input.recipient.type,
      recipientId: input.recipient.id,
      channel,
      templateKey: template.key,
      templateVersion: template.version,
      priority,
      destinationMasked: input.destinationMasked,
      relatedType: input.related?.type ?? null,
      relatedId: input.related?.id ?? null,
    });
    const sealed = this.crypto.encrypt(JSON.stringify(message), sealContext(id)).toString('base64');
    await this.queue.enqueue(
      tx,
      channel === 'sms' ? 'notifications.send_sms' : 'notifications.send_email',
      { notificationId: id, sealed },
      { priority: JOB_PRIORITY[priority] },
    );
    return id;
  }
}
