// Read-only queries for the super admin Errors and Service health screens (ER-09, ER-11). The
// error_events rows are written by platform/error-index.ts; everything else here reads other
// modules' tables and pg-boss.
import { sql } from 'drizzle-orm';

import { auditLogInAudit } from '../../db/schema.ts';

import type { Tx } from '../../platform/db.ts';

const iso = (d: Date) => d.toISOString();

export interface ErrorFilters {
  from: Date;
  /** Code prefix, e.g. 'PAY'. */
  module: string | null;
  organisationId: string | null;
  release: string | null;
  /** Browser name, e.g. 'Chrome' (gap 96). */
  browser?: string | null;
}

/** One row per code and store: sampled occurrences, newest severity, release and link. */
export async function errorSummaries(tx: Tx, f: ErrorFilters, limit: number) {
  const result = await tx.execute<{
    code: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    count: number;
    store_name: string | null;
    last_seen_at: Date;
    release: string;
    glitchtip_url: string | null;
    browser: string | null;
    organisation_id: string | null;
    resolved_release: string | null;
    resolved_at: Date | null;
  }>(sql`
    SELECT e.code, o.name AS store_name, count(*)::int AS count, e.organisation_id,
           mode() WITHIN GROUP (ORDER BY e.browser) AS browser,
           (SELECT r.release FROM error_resolutions r WHERE r.code = e.code
             ORDER BY r.resolved_at DESC LIMIT 1) AS resolved_release,
           (SELECT r.resolved_at FROM error_resolutions r WHERE r.code = e.code
             ORDER BY r.resolved_at DESC LIMIT 1) AS resolved_at,
           max(e.occurred_at) AS last_seen_at,
           (array_agg(e.severity ORDER BY e.occurred_at DESC))[1] AS severity,
           (array_agg(e.release ORDER BY e.occurred_at DESC))[1] AS release,
           (array_agg(e.glitchtip_url ORDER BY e.occurred_at DESC)
              FILTER (WHERE e.glitchtip_url IS NOT NULL))[1] AS glitchtip_url
      FROM error_events e LEFT JOIN organisations o ON o.id = e.organisation_id
     WHERE e.occurred_at >= ${iso(f.from)}::timestamptz
       AND (${f.module}::text IS NULL OR e.code LIKE ${f.module}::text || '-%')
       AND (${f.organisationId}::uuid IS NULL OR e.organisation_id = ${f.organisationId}::uuid)
       AND (${f.release}::text IS NULL OR e.release = ${f.release}::text)
       AND (${f.browser ?? null}::text IS NULL OR e.browser ILIKE ${f.browser ?? null}::text || '%')
     GROUP BY e.code, e.organisation_id, o.name
     ORDER BY last_seen_at DESC, e.code
     LIMIT ${limit}`);
  return result.rows.map((r) => ({
    ...r,
    last_seen_at: new Date(r.last_seen_at),
    resolved_at: r.resolved_at === null ? null : new Date(r.resolved_at),
  }));
}

// ---- gap 96: the Errors screen's figures --------------------------------------------------------

export async function upsertClientSession(
  tx: Tx,
  s: { sid: string; release: string; errored: boolean; now: Date },
) {
  await tx.execute(sql`
    INSERT INTO client_sessions (sid, release, started_at, errored, updated_at)
    VALUES (${s.sid}, ${s.release}, ${iso(s.now)}::timestamptz, ${s.errored}, ${iso(s.now)}::timestamptz)
    ON CONFLICT (sid) DO UPDATE
       SET errored = client_sessions.errored OR excluded.errored, updated_at = excluded.updated_at`);
}

/** Sessions and errored sessions since `from`, overall and per release (newest first). */
export async function sessionFigures(tx: Tx, from: Date) {
  const result = await tx.execute<{
    release: string;
    sessions: number;
    errored: number;
    first_seen: Date | string;
  }>(sql`
    SELECT release, count(*)::int AS sessions, (count(*) FILTER (WHERE errored))::int AS errored,
           min(started_at) AS first_seen
      FROM client_sessions WHERE started_at >= ${iso(from)}::timestamptz
     GROUP BY release ORDER BY min(started_at) DESC`);
  return result.rows.map((r) => ({ ...r, first_seen: new Date(r.first_seen) }));
}

/** Indexed error events since `from`, by release and by browser name. */
export async function eventFigures(tx: Tx, from: Date) {
  const [byRelease, byBrowser] = await Promise.all([
    tx.execute<{ release: string; events: number }>(sql`
      SELECT release, count(*)::int AS events FROM error_events
       WHERE occurred_at >= ${iso(from)}::timestamptz GROUP BY release`),
    tx.execute<{ browser: string; events: number }>(sql`
      SELECT coalesce(split_part(browser, ' ', 1), 'Unknown') AS browser, count(*)::int AS events
        FROM error_events
       WHERE occurred_at >= ${iso(from)}::timestamptz AND app <> 'api' AND app <> 'worker'
       GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
  ]);
  return { byRelease: byRelease.rows, byBrowser: byBrowser.rows };
}

// ---- gap 97: one error event and resolving it ---------------------------------------------------

export async function latestEvent(tx: Tx, code: string, organisationId: string | null) {
  const result = await tx.execute<{
    id: string;
    code: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    app: string;
    release: string;
    environment: string;
    occurred_at: Date | string;
    store_name: string | null;
    branch_name: string | null;
    route_or_screen: string | null;
    browser: string | null;
    device: string | null;
    role: string | null;
    request_id: string | null;
    glitchtip_url: string | null;
  }>(sql`
    SELECT e.id, e.code, e.severity, e.app, e.release, e.environment, e.occurred_at,
           o.name AS store_name, b.name AS branch_name, e.route_or_screen, e.browser, e.device,
           e.role, e.request_id, e.glitchtip_url
      FROM error_events e
      LEFT JOIN organisations o ON o.id = e.organisation_id
      LEFT JOIN branches b ON b.id = e.branch_id
     WHERE e.code = ${code}
       AND (${organisationId}::uuid IS NULL OR e.organisation_id = ${organisationId}::uuid)
     ORDER BY e.occurred_at DESC LIMIT 1`);
  return result.rows[0];
}

export async function latestResolution(tx: Tx, code: string) {
  const result = await tx.execute<{
    release: string;
    note: string | null;
    resolved_at: Date | string;
    by_name: string | null;
  }>(sql`
    SELECT r.release, r.note, r.resolved_at, u.name AS by_name
      FROM error_resolutions r LEFT JOIN users u ON u.id = r.resolved_by
     WHERE r.code = ${code} ORDER BY r.resolved_at DESC LIMIT 1`);
  return result.rows[0];
}

/** Events of a code after its resolution, in another release: it came back. */
export async function eventsSince(tx: Tx, code: string, since: Date, release: string) {
  const result = await tx.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM error_events
     WHERE code = ${code} AND occurred_at > ${iso(since)}::timestamptz
       AND release <> ${release}`);
  return result.rows[0]?.n ?? 0;
}

export async function insertResolution(
  tx: Tx,
  r: { code: string; release: string; note: string | null; by: string; now: Date },
) {
  await tx.execute(sql`
    INSERT INTO error_resolutions (code, release, note, resolved_by, resolved_at)
    VALUES (${r.code}, ${r.release}, ${r.note}, ${r.by}, ${iso(r.now)}::timestamptz)`);
}

// ---- service health ----------------------------------------------------------------------------

/** Jobs waiting past their start time, and jobs that failed for good in the last hour. */
export async function queueState(tx: Tx, now: Date) {
  const result = await tx.execute<{
    backlog: number;
    oldest_seconds: number | null;
    failed: number;
  }>(
    sql`
      SELECT count(*) FILTER (WHERE state IN ('created', 'retry')
                                AND start_after < ${iso(now)}::timestamptz - interval '1 minute')::int
               AS backlog,
             extract(epoch FROM ${iso(now)}::timestamptz
                     - min(start_after) FILTER (WHERE state IN ('created', 'retry')
                                                  AND start_after < ${iso(now)}::timestamptz))::int
               AS oldest_seconds,
             count(*) FILTER (WHERE state = 'failed'
                                AND completed_on > ${iso(now)}::timestamptz - interval '1 hour')::int
               AS failed
        FROM pgboss.job`,
  );
  return result.rows[0] ?? { backlog: 0, oldest_seconds: null, failed: 0 };
}

export async function posState(tx: Tx) {
  const result = await tx.execute<{ status: string; n: number }>(sql`
    SELECT status, count(*)::int AS n FROM pos_connections GROUP BY status`);
  return Object.fromEntries(result.rows.map((r) => [r.status, r.n])) as Record<string, number>;
}

/** Shopper code SMS over the last 30 minutes (AD §10.5: delivery < 90% is high). */
export async function smsState(tx: Tx, now: Date) {
  const result = await tx.execute<{ total: number; delivered: number; failed: number }>(sql`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
           count(*) FILTER (WHERE status = 'failed')::int AS failed
      FROM notifications
     WHERE channel = 'sms' AND created_at > ${iso(now)}::timestamptz - interval '30 minutes'
       AND status <> 'queued'`);
  return result.rows[0] ?? { total: 0, delivered: 0, failed: 0 };
}

/** Email today (WAT): sent, held by the daily budget, failed. */
export async function emailState(tx: Tx, startOfToday: Date) {
  const result = await tx.execute<{ sent: number; held: number; failed: number }>(sql`
    SELECT count(*) FILTER (WHERE status IN ('sent', 'delivered'))::int AS sent,
           count(*) FILTER (WHERE status = 'held_quota')::int AS held,
           count(*) FILTER (WHERE status = 'failed')::int AS failed
      FROM notifications
     WHERE channel = 'email' AND created_at >= ${iso(startOfToday)}::timestamptz`);
  return result.rows[0] ?? { sent: 0, held: 0, failed: 0 };
}

/** Platform alerts whose Telegram send failed (email fallback used) in the last 24 hours. */
export async function telegramState(tx: Tx, now: Date) {
  const result = await tx.execute<{ sent: number; failed: number }>(sql`
    SELECT count(*) FILTER (WHERE telegram_status = 'sent')::int AS sent,
           count(*) FILTER (WHERE telegram_status = 'failed')::int AS failed
      FROM alerts
     WHERE scope = 'platform' AND last_seen_at > ${iso(now)}::timestamptz - interval '24 hours'`);
  return result.rows[0] ?? { sent: 0, failed: 0 };
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    action: string;
    targetType: string;
    after: unknown;
    reason: string | null;
    requestId: string | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ...row });
}

// ---- backups (AD §12.6) --------------------------------------------------------------------------

export type ArchiverState = {
  archive_mode: string;
  /** Seconds since the last WAL segment was archived; null if none ever was. */
  archived_age_seconds: number | null;
  /** Seconds since archiving last failed, if it failed after the last success. */
  failing_seconds: number | null;
  /** WAL segments written since the last one archived (0 when archiving keeps up). */
  segments_behind: number | null;
};

/**
 * pg_stat_archiver, plus how far the current WAL file is ahead of the last archived one: an idle
 * database switches no segments, so an old `last_archived_time` alone is not a problem.
 */
export async function archiverState(tx: Tx, now: Date): Promise<ArchiverState> {
  const result = await tx.execute<ArchiverState>(sql`
    SELECT current_setting('archive_mode') AS archive_mode,
           extract(epoch FROM ${iso(now)}::timestamptz - a.last_archived_time)::int
             AS archived_age_seconds,
           CASE WHEN a.last_failed_time IS NOT NULL
                 AND (a.last_archived_time IS NULL OR a.last_failed_time > a.last_archived_time)
                THEN extract(epoch FROM ${iso(now)}::timestamptz - a.last_failed_time)::int
           END AS failing_seconds,
           CASE WHEN a.last_archived_wal ~ '^[0-9A-F]{24}$' THEN
             ((('x' || substr(pg_walfile_name(pg_current_wal_lsn()), 9, 8))::bit(32)::bigint * 256
               + ('x' || substr(pg_walfile_name(pg_current_wal_lsn()), 17, 8))::bit(32)::bigint)
            - (('x' || substr(a.last_archived_wal, 9, 8))::bit(32)::bigint * 256
               + ('x' || substr(a.last_archived_wal, 17, 8))::bit(32)::bigint) - 1)::int
           END AS segments_behind
      FROM pg_stat_archiver a`);
  return (
    result.rows[0] ?? {
      archive_mode: 'off',
      archived_age_seconds: null,
      failing_seconds: null,
      segments_behind: null,
    }
  );
}

export type BackupState = {
  last_ok_backup_hours: number | null;
  last_backup_failed: boolean;
  last_drill_hours: number | null;
  last_drill_ok: boolean | null;
  last_drill_minutes: number | null;
};

export async function backupState(tx: Tx, now: Date): Promise<BackupState> {
  const result = await tx.execute<BackupState>(sql`
    SELECT
      (SELECT extract(epoch FROM ${iso(now)}::timestamptz - max(finished_at))::int / 3600.0
         FROM backup_runs WHERE kind <> 'restore_drill' AND ok)::float AS last_ok_backup_hours,
      coalesce((SELECT NOT ok FROM backup_runs WHERE kind <> 'restore_drill'
                 ORDER BY finished_at DESC LIMIT 1), false) AS last_backup_failed,
      (SELECT extract(epoch FROM ${iso(now)}::timestamptz - max(finished_at))::int / 3600.0
         FROM backup_runs WHERE kind = 'restore_drill')::float AS last_drill_hours,
      (SELECT ok FROM backup_runs WHERE kind = 'restore_drill'
        ORDER BY finished_at DESC LIMIT 1) AS last_drill_ok,
      (SELECT round(extract(epoch FROM finished_at - started_at) / 60.0, 1) FROM backup_runs
        WHERE kind = 'restore_drill' ORDER BY finished_at DESC LIMIT 1)::float AS last_drill_minutes`);
  return (
    result.rows[0] ?? {
      last_ok_backup_hours: null,
      last_backup_failed: false,
      last_drill_hours: null,
      last_drill_ok: null,
      last_drill_minutes: null,
    }
  );
}

// ---- critical watches (AD §10.5) ---------------------------------------------------------------

export type OpsState = {
  /** Attempts that ended in success or failure in the last 10 minutes (abandoned ones excluded). */
  attempts_done: number;
  attempts_succeeded: number;
  /** Receipts in the last day whose order has no successful attempt (issued over a minute ago). */
  receipts_unpaid: number;
  receipt_example: string | null;
  /** API requests and 5xx answers over the last 5 whole minutes. */
  requests: number;
  errors_5xx: number;
  disk_used_pct: number | null;
  disk_detail: string | null;
  disk_age_minutes: number | null;
};

export async function opsState(tx: Tx, now: Date): Promise<OpsState> {
  const at = sql`${iso(now)}::timestamptz`;
  const result = await tx.execute<OpsState>(sql`
    WITH done AS (
      SELECT status FROM payment_attempts
       WHERE updated_at > ${at} - interval '10 minutes' AND status IN ('success', 'failed')
    ), unpaid AS (
      SELECT r.receipt_number FROM receipts r
       WHERE r.issued_at > ${at} - interval '1 day' AND r.issued_at < ${at} - interval '1 minute'
         AND NOT EXISTS (SELECT 1 FROM payment_attempts a
                          WHERE a.order_id = r.order_id AND a.status = 'success')
    ), http AS (
      SELECT coalesce(sum(requests), 0)::int AS requests, coalesce(sum(errors_5xx), 0)::int AS errors
        FROM http_minute_stats
       WHERE minute >= date_trunc('minute', ${at}) - interval '5 minutes'
         AND minute < date_trunc('minute', ${at})
    )
    SELECT (SELECT count(*) FROM done)::int AS attempts_done,
           (SELECT count(*) FILTER (WHERE status = 'success') FROM done)::int AS attempts_succeeded,
           (SELECT count(*) FROM unpaid)::int AS receipts_unpaid,
           (SELECT min(receipt_number) FROM unpaid) AS receipt_example,
           http.requests, http.errors AS errors_5xx,
           (SELECT value FROM host_checks WHERE check_key = 'disk_used_pct')::float AS disk_used_pct,
           (SELECT detail FROM host_checks WHERE check_key = 'disk_used_pct') AS disk_detail,
           (SELECT extract(epoch FROM ${at} - observed_at)::int / 60 FROM host_checks
             WHERE check_key = 'disk_used_pct') AS disk_age_minutes
      FROM http`);
  const row = result.rows[0];
  if (!row) throw new Error('ops state query returned no row');
  return row;
}

/** Two days of per-minute request counts is plenty for a 5-minute rule. */
export async function purgeRequestStats(tx: Tx, now: Date) {
  await tx.execute(
    sql`DELETE FROM http_minute_stats WHERE minute < ${iso(now)}::timestamptz - interval '2 days'`,
  );
}
