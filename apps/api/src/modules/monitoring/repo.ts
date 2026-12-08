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
