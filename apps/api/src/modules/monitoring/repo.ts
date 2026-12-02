// Read-only queries for the super admin Errors and Service health screens (ER-09, ER-11). The
// error_events rows are written by platform/error-index.ts; everything else here reads other
// modules' tables and pg-boss.
import { sql } from 'drizzle-orm';

import type { Tx } from '../../platform/db.ts';

const iso = (d: Date) => d.toISOString();

export interface ErrorFilters {
  from: Date;
  /** Code prefix, e.g. 'PAY'. */
  module: string | null;
  organisationId: string | null;
  release: string | null;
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
  }>(sql`
    SELECT e.code, o.name AS store_name, count(*)::int AS count,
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
     GROUP BY e.code, e.organisation_id, o.name
     ORDER BY last_seen_at DESC, e.code
     LIMIT ${limit}`);
  return result.rows.map((r) => ({ ...r, last_seen_at: new Date(r.last_seen_at) }));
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
