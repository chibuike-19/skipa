// Only this file touches analytics.events and analytics.forward_state. The live view and overview
// read (never write) today's orders, sessions, attempts, exit checks, exit devices and alerts:
// store-facing figures come from our own tables, never from the analytics tool (AN-10).
import { sql } from 'drizzle-orm';

import { events as analyticsEvents } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type NewEvent = typeof analyticsEvents.$inferInsert;
type Range = { start: Date; endExclusive: Date };
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const uuids = (ids: readonly string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;

export async function insertEvent(tx: Tx, row: NewEvent) {
  await tx.insert(analyticsEvents).values(row);
}

/** Client events, a retry stored once (client_event_id, occurred_at). Returns how many are new. */
export async function insertClientEvents(tx: Tx, rows: NewEvent[]) {
  if (rows.length === 0) return 0;
  const created = await tx
    .insert(analyticsEvents)
    .values(rows)
    .onConflictDoNothing()
    .returning({ id: analyticsEvents.id });
  return created.length;
}

/** The shopping session an event names, if it belongs to this device or shopper. */
export async function shoppingScope(
  tx: Tx,
  sessionId: string,
  owner: { deviceId: string | null; shopperId: string | null },
) {
  const result = await tx.execute<{ organisation_id: string; branch_id: string }>(sql`
    SELECT organisation_id, branch_id FROM shopping_sessions
     WHERE id = ${sessionId}
       AND (device_id = ${owner.deviceId}::uuid OR shopper_id = ${owner.shopperId}::uuid)`);
  const r = result.rows[0];
  return r ? { organisationId: r.organisation_id, branchId: r.branch_id } : undefined;
}

// ---- live view (SD-01, SD-04) and overview (SA-02, SA-06) ---------------------------------------

/**
 * Today's figures for a scope: one organisation (optionally some branches) or the whole platform
 * (organisationId null).
 */
export async function today(
  tx: Tx,
  scope: { organisationId: string | null; branchIds: readonly string[] | null },
  day: Range,
  now: Date,
) {
  const org = (column: string) =>
    scope.organisationId === null
      ? sql`true`
      : sql`${sql.raw(column)} = ${scope.organisationId}::uuid`;
  const branch = (column: string) =>
    scope.branchIds === null ? sql`true` : sql`${sql.raw(column)} = ANY(${uuids(scope.branchIds)})`;
  const result = await tx.execute<{
    sales: string;
    receipts: number;
    shoppers: number;
    checks: number;
    mismatches: number;
    in_store: number;
    confirming: number;
  }>(sql`
    SELECT
      (SELECT coalesce(sum(total_kobo), 0) FROM orders
        WHERE ${org('organisation_id')} AND ${branch('branch_id')}
          AND paid_at >= ${ts(day.start)} AND paid_at < ${ts(day.endExclusive)}
          AND status NOT IN ('created', 'pending', 'failed')) AS sales,
      (SELECT count(*)::int FROM orders
        WHERE ${org('organisation_id')} AND ${branch('branch_id')}
          AND paid_at >= ${ts(day.start)} AND paid_at < ${ts(day.endExclusive)}
          AND status NOT IN ('created', 'pending', 'failed')) AS receipts,
      (SELECT count(DISTINCT device_id)::int FROM shopping_sessions
        WHERE ${org('organisation_id')} AND ${branch('branch_id')}
          AND started_at >= ${ts(day.start)} AND started_at < ${ts(day.endExclusive)}) AS shoppers,
      (SELECT count(*)::int FROM exit_checks
        WHERE ${org('organisation_id')} AND ${branch('branch_id')}
          AND completed_at >= ${ts(day.start)} AND completed_at < ${ts(day.endExclusive)}) AS checks,
      (SELECT count(*)::int FROM exit_checks
        WHERE ${org('organisation_id')} AND ${branch('branch_id')} AND result = 'mismatch'
          AND completed_at >= ${ts(day.start)} AND completed_at < ${ts(day.endExclusive)}) AS mismatches,
      (SELECT count(*)::int FROM shopping_sessions
        WHERE ${org('organisation_id')} AND ${branch('branch_id')}
          AND status IN ('active', 'checkout')
          AND last_activity_at >= ${ts(new Date(now.getTime() - 30 * 60_000))}) AS in_store,
      (SELECT count(*)::int FROM payment_attempts a JOIN orders o ON o.id = a.order_id
        WHERE ${org('o.organisation_id')} AND ${branch('o.branch_id')}
          AND a.status IN ('initialized', 'pending') AND o.status = 'pending'
          AND a.created_at >= ${ts(new Date(now.getTime() - 24 * 3_600_000))}) AS confirming`);
  const r = result.rows[0];
  return {
    salesKobo: Number(r?.sales ?? 0),
    receipts: r?.receipts ?? 0,
    shoppers: r?.shoppers ?? 0,
    exitChecks: r?.checks ?? 0,
    mismatches: r?.mismatches ?? 0,
    shoppersInStore: r?.in_store ?? 0,
    paymentsConfirming: r?.confirming ?? 0,
  };
}

/** Exit phones: a store's (optionally some branches'), or the platform's offline ones. */
export async function exitDevices(
  tx: Tx,
  scope: { organisationId: string | null; branchIds: readonly string[] | null },
  now: Date,
) {
  const fresh = ts(new Date(now.getTime() - 45_000));
  const result = await tx.execute<{
    id: string;
    label: string;
    online: boolean;
    last_heartbeat_at: Date | string | null;
  }>(sql`
    SELECT id, label, (status = 'online' AND last_heartbeat_at >= ${fresh}) AS online,
           last_heartbeat_at
      FROM exit_devices
     WHERE ${scope.organisationId === null ? sql`NOT (status = 'online' AND last_heartbeat_at >= ${fresh})` : sql`organisation_id = ${scope.organisationId}::uuid`}
       AND ${scope.branchIds === null ? sql`true` : sql`branch_id = ANY(${uuids(scope.branchIds)})`}
     ORDER BY label, id
     LIMIT 50`);
  return result.rows.map((r) => ({
    id: r.id,
    label: r.label,
    status: r.online ? ('online' as const) : ('offline' as const),
    lastHeartbeatAt:
      r.last_heartbeat_at === null ? null : new Date(r.last_heartbeat_at).toISOString(),
  }));
}

/**
 * What needs action now: open alerts, most severe and newest first. A store's (its branches and
 * store-wide), or the platform's critical and high ones.
 */
export async function needsAction(
  tx: Tx,
  scope: { organisationId: string | null; branchIds: readonly string[] | null },
) {
  const result = await tx.execute<{
    id: string;
    severity: 'critical' | 'high' | 'medium' | 'low' | 'store';
    code: string;
    title: string;
    body: string;
    link_path: string | null;
    status: 'open' | 'acknowledged' | 'resolved';
    occurrences: number;
    first_seen_at: Date | string;
    last_seen_at: Date | string;
  }>(sql`
    SELECT id, severity, code, title, body, link_path, status, occurrences, first_seen_at,
           last_seen_at
      FROM alerts
     WHERE status = 'open' AND ${
       scope.organisationId === null
         ? sql`scope = 'platform' AND severity IN ('critical', 'high')`
         : sql`scope IN ('organisation', 'branch') AND organisation_id = ${scope.organisationId}::uuid
               AND (${scope.branchIds === null} OR branch_id IS NULL
                    OR branch_id = ANY(${uuids(scope.branchIds ?? [])}))`
     }
     ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'store' THEN 2
                            WHEN 'medium' THEN 3 ELSE 4 END, last_seen_at DESC
     LIMIT 20`);
  return result.rows.map((r) => ({
    id: r.id,
    severity: r.severity,
    code: r.code,
    title: r.title,
    body: r.body,
    linkPath: r.link_path,
    status: r.status,
    occurrences: r.occurrences,
    firstSeenAt: new Date(r.first_seen_at).toISOString(),
    lastSeenAt: new Date(r.last_seen_at).toISOString(),
  }));
}

// ---- partitions and forwarding (AD §9.2, AN-11) --------------------------------------------------

export async function maintainPartitions(tx: Tx, monthsAhead: number, keepMonths: number) {
  const created = await tx.execute<{ n: number }>(
    sql`SELECT analytics.ensure_partitions(${monthsAhead}) AS n`,
  );
  const dropped = await tx.execute<{ n: number }>(
    sql`SELECT analytics.drop_partitions_older_than(${keepMonths}) AS n`,
  );
  return { created: created.rows[0]?.n ?? 0, dropped: dropped.rows[0]?.n ?? 0 };
}

/** The forwarder's cursor, created at "now" the first time (history is not back-filled). */
export async function lockForwardState(tx: Tx, now: Date, month: string) {
  await tx.execute(sql`
    INSERT INTO analytics.forward_state (target, last_received_at, last_id, month, month_count)
    VALUES ('posthog', ${ts(now)}, '00000000-0000-0000-0000-000000000000', ${month}::date, 0)
    ON CONFLICT (target) DO NOTHING`);
  const result = await tx.execute<{
    last_received_at: Date | string;
    last_id: string;
    month: string;
    month_count: number;
  }>(sql`
    SELECT last_received_at, last_id, month::text AS month, month_count
      FROM analytics.forward_state WHERE target = 'posthog' FOR UPDATE`);
  const r = result.rows[0];
  if (!r) throw new Error('forward_state missing');
  return {
    lastReceivedAt: new Date(r.last_received_at),
    lastId: r.last_id,
    monthCount: r.month === month ? r.month_count : 0,
  };
}

export async function eventsAfter(tx: Tx, cursor: { receivedAt: Date; id: string }, limit: number) {
  const result = await tx.execute<{
    id: string;
    event_name: string;
    occurred_at: Date | string;
    received_at: Date | string;
    source: 'client' | 'server';
    device_id: string | null;
    shopper_id: string | null;
    user_id: string | null;
    session_id: string | null;
    organisation_id: string | null;
    branch_id: string | null;
    app: string;
    app_version: string;
    platform: string;
    device: string | null;
    browser: string | null;
    network_type: string | null;
    screen: string | null;
    properties: Record<string, unknown>;
  }>(sql`
    SELECT id, event_name, occurred_at, received_at, source, device_id, shopper_id, user_id,
           session_id, organisation_id, branch_id, app, app_version, platform, device, browser,
           network_type, screen, properties
      FROM analytics.events
     WHERE (received_at, id) > (${ts(cursor.receivedAt)}, ${cursor.id}::uuid)
     ORDER BY received_at, id
     LIMIT ${limit}`);
  return result.rows.map((r) => ({ ...r, receivedAt: new Date(r.received_at) }));
}

export async function saveForwardState(
  tx: Tx,
  state: { lastReceivedAt: Date; lastId: string; month: string; monthCount: number },
) {
  await tx.execute(sql`
    UPDATE analytics.forward_state
       SET last_received_at = ${ts(state.lastReceivedAt)}, last_id = ${state.lastId}::uuid,
           month = ${state.month}::date, month_count = ${state.monthCount}
     WHERE target = 'posthog'`);
}
