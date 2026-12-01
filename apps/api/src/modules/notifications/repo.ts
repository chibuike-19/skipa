// Only this file touches the notifications tables.
import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';

import { emailSuppressions, notifications, notificationTemplates } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';
import type { Channel, Template } from './templates.ts';

export type NotificationStatus =
  'queued' | 'held_quota' | 'sent' | 'delivered' | 'failed' | 'fallback_sent';
export type Priority = 'critical' | 'normal' | 'bulk';
export type RecipientType = 'shopper' | 'guest' | 'user' | 'platform_group';

export interface NewNotification {
  organisationId: string | null;
  recipientType: RecipientType;
  recipientId: string | null;
  channel: Channel;
  templateKey: string;
  templateVersion: number;
  priority: Priority;
  destinationMasked: string;
  relatedType: string | null;
  relatedId: string | null;
}

export async function insertNotification(tx: Tx, row: NewNotification): Promise<string> {
  const [inserted] = await tx
    .insert(notifications)
    .values({ ...row, status: 'queued' })
    .returning({ id: notifications.id });
  if (!inserted) throw new Error('notification insert returned no row');
  return inserted.id;
}

export async function findNotification(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: notifications.id,
      channel: notifications.channel,
      status: notifications.status,
      priority: notifications.priority,
      templateKey: notifications.templateKey,
      attempts: notifications.attempts,
      provider: notifications.provider,
    })
    .from(notifications)
    .where(eq(notifications.id, id))
    .for('update');
  return row;
}

export async function recordAttempt(tx: Tx, id: string) {
  await tx
    .update(notifications)
    .set({ attempts: sql`${notifications.attempts} + 1` })
    .where(eq(notifications.id, id));
}

export async function markSent(
  tx: Tx,
  id: string,
  result: { provider: string; providerMessageId: string | null; status: 'sent' | 'fallback_sent' },
) {
  await tx
    .update(notifications)
    .set({
      status: result.status,
      provider: result.provider,
      providerMessageId: result.providerMessageId,
      errorCode: null,
      sentAt: new Date(),
    })
    .where(eq(notifications.id, id));
}

export async function markFailed(tx: Tx, id: string, errorCode: string, provider?: string) {
  await tx
    .update(notifications)
    .set({ status: 'failed', errorCode, ...(provider !== undefined && { provider }) })
    .where(eq(notifications.id, id));
}

export async function markHeld(tx: Tx, id: string) {
  await tx
    .update(notifications)
    .set({ status: 'held_quota', errorCode: 'NOTIF-004' })
    .where(eq(notifications.id, id));
}

/** Emails handed to the provider since `since` (budget guard, AD-14). */
export async function countEmailsSentSince(tx: Tx, since: Date): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(notifications)
    .where(
      and(
        eq(notifications.channel, 'email'),
        inArray(notifications.status, ['sent', 'delivered', 'fallback_sent']),
        gte(notifications.sentAt, since),
      ),
    );
  return row?.n ?? 0;
}

/** Serialises budget checks across workers for the rest of the transaction. */
export async function lockEmailBudget(tx: Tx) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('notifications.email_budget'))`);
}

export async function activeTemplate(
  tx: Tx,
  key: string,
  channel: Channel,
): Promise<Template | undefined> {
  const [row] = await tx
    .select({
      key: notificationTemplates.key,
      channel: notificationTemplates.channel,
      version: notificationTemplates.version,
      subject: notificationTemplates.subject,
      body: notificationTemplates.body,
    })
    .from(notificationTemplates)
    .where(
      and(
        eq(notificationTemplates.key, key),
        eq(notificationTemplates.channel, channel),
        eq(notificationTemplates.locale, 'en'),
        eq(notificationTemplates.active, true),
      ),
    )
    .orderBy(desc(notificationTemplates.version))
    .limit(1);
  return row && { ...row, channel: row.channel as Channel };
}

// ---- delivery reports (SKP-14) -----------------------------------------------------------------

export async function lockByProviderMessage(tx: Tx, provider: string, providerMessageId: string) {
  const [row] = await tx
    .select({
      id: notifications.id,
      channel: notifications.channel,
      status: notifications.status,
      templateKey: notifications.templateKey,
    })
    .from(notifications)
    .where(
      and(
        eq(notifications.provider, provider),
        eq(notifications.providerMessageId, providerMessageId),
      ),
    )
    .for('update');
  return row;
}

export async function markDelivered(tx: Tx, id: string, at: Date) {
  await tx
    .update(notifications)
    .set({ status: 'delivered', deliveredAt: at, errorCode: null })
    .where(eq(notifications.id, id));
}

export async function suppressEmail(
  tx: Tx,
  emailHmac: Buffer,
  reason: 'hard_bounce' | 'complaint',
) {
  await tx.insert(emailSuppressions).values({ emailHmac, reason }).onConflictDoNothing();
}

export async function isEmailSuppressed(tx: Tx, emailHmac: Buffer): Promise<boolean> {
  const [row] = await tx
    .select({ reason: emailSuppressions.reason })
    .from(emailSuppressions)
    .where(eq(emailSuppressions.emailHmac, emailHmac));
  return row !== undefined;
}

// ---- alerts (alert centre; Telegram fan-out arrives in M6) ----------------------------------------

export interface NewAlert {
  scope: 'platform' | 'organisation' | 'branch';
  organisationId: string | null;
  branchId: string | null;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'store';
  code: string;
  title: string;
  body: string;
  linkPath: string | null;
  dedupeKey: string;
}

/** An open alert with the same dedupe key counts one more occurrence instead of a new row. */
export async function raiseAlert(tx: Tx, alert: NewAlert, now: Date) {
  await tx.execute(sql`
    INSERT INTO alerts (scope, organisation_id, branch_id, severity, code, title, body, link_path,
                        dedupe_key, first_seen_at, last_seen_at)
    VALUES (${alert.scope}, ${alert.organisationId}, ${alert.branchId}, ${alert.severity},
            ${alert.code}, ${alert.title}, ${alert.body}, ${alert.linkPath}, ${alert.dedupeKey},
            ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)
    ON CONFLICT (dedupe_key) WHERE status <> 'resolved'
      DO UPDATE SET occurrences = alerts.occurrences + 1, last_seen_at = EXCLUDED.last_seen_at`);
}

/** Raise an alert only if none with this key is open; true when this call raised it. */
export async function raiseNewAlert(tx: Tx, alert: NewAlert, now: Date) {
  const result = await tx.execute<{ id: string }>(sql`
    INSERT INTO alerts (scope, organisation_id, branch_id, severity, code, title, body, link_path,
                        dedupe_key, first_seen_at, last_seen_at)
    VALUES (${alert.scope}, ${alert.organisationId}, ${alert.branchId}, ${alert.severity},
            ${alert.code}, ${alert.title}, ${alert.body}, ${alert.linkPath}, ${alert.dedupeKey},
            ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)
    ON CONFLICT (dedupe_key) WHERE status <> 'resolved' DO NOTHING
    RETURNING id`);
  return result.rows.length === 1;
}

export async function resolveAlert(tx: Tx, dedupeKey: string, now: Date) {
  await tx.execute(sql`
    UPDATE alerts SET status = 'resolved', resolved_at = ${now.toISOString()}::timestamptz
     WHERE dedupe_key = ${dedupeKey} AND status <> 'resolved'`);
}
