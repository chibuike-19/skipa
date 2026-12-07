// Only this file touches the notifications tables: notifications, notification_templates,
// notification_preferences, alerts and email_suppressions. (Organisation names are read for the
// Telegram line.)
import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  emailSuppressions,
  notificationPreferences,
  notifications,
  notificationTemplates,
} from '../../db/schema.ts';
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

/**
 * An open alert with the same dedupe key counts one more occurrence instead of a new row. Returns
 * its id and whether this call created it.
 */
export async function raiseAlert(tx: Tx, alert: NewAlert, now: Date) {
  const result = await tx.execute<{ id: string; inserted: boolean }>(sql`
    INSERT INTO alerts (scope, organisation_id, branch_id, severity, code, title, body, link_path,
                        dedupe_key, first_seen_at, last_seen_at)
    VALUES (${alert.scope}, ${alert.organisationId}, ${alert.branchId}, ${alert.severity},
            ${alert.code}, ${alert.title}, ${alert.body}, ${alert.linkPath}, ${alert.dedupeKey},
            ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)
    ON CONFLICT (dedupe_key) WHERE status <> 'resolved'
      DO UPDATE SET occurrences = alerts.occurrences + 1, last_seen_at = EXCLUDED.last_seen_at
    RETURNING id, (xmax = 0) AS inserted`);
  const row = result.rows[0];
  if (!row) throw new Error('alert upsert returned no row');
  return row;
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
  return result.rows[0]?.id ?? null;
}

export async function resolveAlert(tx: Tx, dedupeKey: string, now: Date) {
  await tx.execute(sql`
    UPDATE alerts SET status = 'resolved', resolved_at = ${now.toISOString()}::timestamptz
     WHERE dedupe_key = ${dedupeKey} AND status <> 'resolved'`);
}

// ---- alert centre (PRD 9, 14.4) -----------------------------------------------------------------

export interface AlertRow {
  id: string;
  scope: string;
  organisationId: string | null;
  branchId: string | null;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'store';
  code: string;
  title: string;
  body: string;
  linkPath: string | null;
  status: 'open' | 'acknowledged' | 'resolved';
  occurrences: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  telegramStatus: string | null;
  telegramSentAt: Date | null;
  storeName: string | null;
  branchName: string | null;
}

type RawAlert = {
  id: string;
  scope: string;
  organisation_id: string | null;
  branch_id: string | null;
  severity: AlertRow['severity'];
  code: string;
  title: string;
  body: string;
  link_path: string | null;
  status: AlertRow['status'];
  occurrences: number;
  first_seen_at: Date | string;
  last_seen_at: Date | string;
  telegram_status: string | null;
  telegram_sent_at: Date | string | null;
  store_name: string | null;
  branch_name: string | null;
};

const alertOut = (r: RawAlert): AlertRow => ({
  id: r.id,
  scope: r.scope,
  organisationId: r.organisation_id,
  branchId: r.branch_id,
  severity: r.severity,
  code: r.code,
  title: r.title,
  body: r.body,
  linkPath: r.link_path,
  status: r.status,
  occurrences: r.occurrences,
  firstSeenAt: new Date(r.first_seen_at),
  lastSeenAt: new Date(r.last_seen_at),
  telegramStatus: r.telegram_status,
  telegramSentAt: r.telegram_sent_at === null ? null : new Date(r.telegram_sent_at),
  storeName: r.store_name,
  branchName: r.branch_name,
});

const alertSelect = sql`
  SELECT a.id, a.scope, a.organisation_id, a.branch_id, a.severity, a.code, a.title, a.body,
         a.link_path, a.status, a.occurrences, a.first_seen_at, a.last_seen_at, a.telegram_status,
         a.telegram_sent_at, o.name AS store_name, b.name AS branch_name
    FROM alerts a LEFT JOIN organisations o ON o.id = a.organisation_id
                  LEFT JOIN branches b ON b.id = a.branch_id`;

export async function alertById(tx: Tx, id: string) {
  const result = await tx.execute<RawAlert>(sql`${alertSelect} WHERE a.id = ${id}`);
  const r = result.rows[0];
  return r ? alertOut(r) : undefined;
}

/**
 * A page of alerts, newest first. Store pages: the organisation's alerts, a manager's limited to
 * their branches and organisation-wide ones, without codes they switched off. Platform: scope
 * platform only.
 */
export async function listAlerts(
  tx: Tx,
  filter: {
    platform: boolean;
    organisationId: string | null;
    branchIds: readonly string[] | null;
    statuses: readonly string[];
    excludeCodes: readonly string[];
    before: string | null;
    limit: number;
  },
) {
  const statuses = `{${filter.statuses.join(',')}}`;
  const excluded = `{${filter.excludeCodes.join(',')}}`;
  const branches = `{${(filter.branchIds ?? []).join(',')}}`;
  const result = await tx.execute<RawAlert>(sql`
    ${alertSelect}
     WHERE ${
       filter.platform
         ? sql`a.scope = 'platform'`
         : sql`a.scope IN ('organisation', 'branch') AND a.organisation_id = ${filter.organisationId}
               AND (${filter.branchIds === null} OR a.branch_id IS NULL
                    OR a.branch_id = ANY(${branches}::uuid[]))`
     }
       AND a.status = ANY(${statuses}::text[])
       AND NOT (a.code = ANY(${excluded}::text[]))
       AND (${filter.before}::uuid IS NULL OR a.id < ${filter.before}::uuid)
     ORDER BY a.id DESC
     LIMIT ${filter.limit}`);
  return result.rows.map(alertOut);
}

export async function acknowledgeAlert(tx: Tx, id: string, userId: string) {
  await tx.execute(sql`
    UPDATE alerts SET status = 'acknowledged', acknowledged_by = ${userId}
     WHERE id = ${id} AND status = 'open'`);
}

// ---- Telegram fan-out (AD-05) -------------------------------------------------------------------

export async function markTelegram(
  tx: Tx,
  id: string,
  outcome: { status: 'sent' | 'failed' | 'not_applicable'; at: Date | null },
) {
  await tx.execute(sql`
    UPDATE alerts SET telegram_status = ${outcome.status},
                      telegram_sent_at = coalesce(${outcome.at?.toISOString() ?? null}::timestamptz,
                                                  telegram_sent_at)
     WHERE id = ${id}`);
}

export async function markEmailFallback(tx: Tx, id: string) {
  await tx.execute(sql`UPDATE alerts SET email_fallback_sent = true WHERE id = ${id}`);
}

/** Open critical platform alerts last sent to Telegram before `before` (sent again, AD §6.9). */
export async function criticalToRenotify(tx: Tx, before: Date) {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT id FROM alerts
     WHERE scope = 'platform' AND severity = 'critical' AND status = 'open'
       AND telegram_sent_at IS NOT NULL
       AND telegram_sent_at < ${before.toISOString()}::timestamptz
     ORDER BY id`);
  return result.rows.map((r) => r.id);
}

/** Medium and low platform alerts first seen since `since`, still open, for the daily digest. */
export async function digestAlerts(tx: Tx, since: Date) {
  const result = await tx.execute<RawAlert>(sql`
    ${alertSelect}
     WHERE a.scope = 'platform' AND a.severity IN ('medium', 'low') AND a.status <> 'resolved'
       AND a.first_seen_at >= ${since.toISOString()}::timestamptz
     ORDER BY a.severity, a.first_seen_at`);
  return result.rows.map(alertOut);
}

/** WAT days in the window on which a receipt email was held by the daily budget (AD-14). */
export async function heldReceiptDays(tx: Tx, since: Date) {
  const result = await tx.execute<{ n: number }>(sql`
    SELECT count(DISTINCT (created_at AT TIME ZONE 'Africa/Lagos')::date)::int AS n
      FROM notifications
     WHERE template_key = 'receipt' AND error_code = 'NOTIF-004'
       AND created_at >= ${since.toISOString()}::timestamptz`);
  return result.rows[0]?.n ?? 0;
}

// ---- preferences (NT-04) -------------------------------------------------------------------------

export async function preferences(tx: Tx, userId: string) {
  return tx
    .select({
      alertKey: notificationPreferences.alertKey,
      inApp: notificationPreferences.inApp,
      email: notificationPreferences.email,
    })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.userId, userId));
}

export async function savePreferences(
  tx: Tx,
  userId: string,
  rows: { alertKey: string; inApp: boolean; email: boolean }[],
) {
  if (rows.length === 0) return;
  await tx
    .insert(notificationPreferences)
    .values(rows.map((r) => ({ ...r, userId })))
    .onConflictDoUpdate({
      target: [notificationPreferences.userId, notificationPreferences.alertKey],
      set: { inApp: sql`excluded.in_app`, email: sql`excluded.email` },
    });
}

// ---- template versions (NT-03) ------------------------------------------------------------------

export async function templateVersions(tx: Tx) {
  return tx
    .select({
      key: notificationTemplates.key,
      channel: notificationTemplates.channel,
      version: notificationTemplates.version,
      subject: notificationTemplates.subject,
      body: notificationTemplates.body,
      active: notificationTemplates.active,
    })
    .from(notificationTemplates)
    .where(eq(notificationTemplates.locale, 'en'))
    .orderBy(
      notificationTemplates.key,
      notificationTemplates.channel,
      desc(notificationTemplates.version),
    );
}

/** The newest stored version, locked so two saves cannot take the same number. */
export async function lockLatestTemplate(tx: Tx, key: string, channel: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`template:${key}:${channel}`}))`);
  const [row] = await tx
    .select({ version: notificationTemplates.version })
    .from(notificationTemplates)
    .where(
      and(
        eq(notificationTemplates.key, key),
        eq(notificationTemplates.channel, channel),
        eq(notificationTemplates.locale, 'en'),
      ),
    )
    .orderBy(desc(notificationTemplates.version))
    .limit(1);
  return row?.version ?? null;
}

export async function insertTemplate(
  tx: Tx,
  row: {
    key: string;
    channel: string;
    version: number;
    subject: string | null;
    body: string;
    active: boolean;
    updatedBy: string;
    now: Date;
  },
) {
  const { now, ...values } = row;
  if (row.active)
    await tx
      .update(notificationTemplates)
      .set({ active: false })
      .where(
        and(
          eq(notificationTemplates.key, row.key),
          eq(notificationTemplates.channel, row.channel),
          eq(notificationTemplates.locale, 'en'),
        ),
      );
  await tx.insert(notificationTemplates).values({ ...values, locale: 'en', createdAt: now });
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    action: string;
    targetType: string;
    before: unknown;
    after: unknown;
    requestId: string | null;
  },
) {
  await tx.insert(auditLogInAudit).values({
    actorType: 'user',
    organisationId: null,
    branchId: null,
    targetId: null,
    reason: null,
    ipHash: null,
    ...row,
  });
}

// ---- daily summary (AD §6.9): read-only figures from other modules' tables -------------------

/** Organisations with a live branch (the 21:30 summary). */
export async function summaryOrganisations(tx: Tx) {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT DISTINCT organisation_id AS id FROM branches WHERE status = 'live' ORDER BY 1`);
  return result.rows.map((r) => r.id);
}

/** Each live branch's day: sales, exit checks, mismatches, refund requests and open alerts. */
export async function branchDay(
  tx: Tx,
  organisationId: string,
  day: { start: Date; endExclusive: Date },
) {
  const from = sql`${day.start.toISOString()}::timestamptz`;
  const to = sql`${day.endExclusive.toISOString()}::timestamptz`;
  const result = await tx.execute<{
    id: string;
    name: string;
    code: string;
    sales: number;
    amount: string;
    checks: number;
    mismatches: number;
    refunds: number;
    open_alerts: number;
  }>(sql`
    SELECT b.id, b.name, b.code,
      (SELECT count(*)::int FROM orders o WHERE o.branch_id = b.id AND o.paid_at >= ${from}
          AND o.paid_at < ${to} AND o.status NOT IN ('created', 'pending', 'failed')) AS sales,
      (SELECT coalesce(sum(o.total_kobo), 0) FROM orders o WHERE o.branch_id = b.id
          AND o.paid_at >= ${from} AND o.paid_at < ${to}
          AND o.status NOT IN ('created', 'pending', 'failed')) AS amount,
      (SELECT count(*)::int FROM exit_checks c WHERE c.branch_id = b.id
          AND c.completed_at >= ${from} AND c.completed_at < ${to}) AS checks,
      (SELECT count(*)::int FROM exit_checks c WHERE c.branch_id = b.id AND c.result = 'mismatch'
          AND c.completed_at >= ${from} AND c.completed_at < ${to}) AS mismatches,
      (SELECT count(*)::int FROM refunds r WHERE r.branch_id = b.id
          AND r.created_at >= ${from} AND r.created_at < ${to}) AS refunds,
      (SELECT count(*)::int FROM alerts a WHERE a.branch_id = b.id AND a.status = 'open') AS open_alerts
      FROM branches b
     WHERE b.organisation_id = ${organisationId} AND b.status = 'live'
     ORDER BY b.name`);
  return result.rows.map((r) => ({
    branchId: r.id,
    name: r.name,
    code: r.code,
    sales: r.sales,
    amountKobo: Number(r.amount),
    checks: r.checks,
    mismatches: r.mismatches,
    refunds: r.refunds,
    openAlerts: r.open_alerts,
  }));
}
