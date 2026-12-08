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

/**
 * One row per branch in view for the store live page (SD-01, SD-03): its Skipa switch, who
 * switched it off and why, and today so far. POS sync is failing when the store's connection is
 * failing or a POS alert is open for the branch or the whole store.
 */
export async function branchRows(
  tx: Tx,
  scope: { organisationId: string; branchIds: readonly string[] | null },
  day: Range,
  now: Date,
) {
  const week = new Date(now.getTime() - 7 * 86_400_000);
  const result = await tx.execute<{
    id: string;
    name: string;
    code: string;
    skipa_enabled: boolean;
    switched_off_at: Date | string | null;
    switched_off_by_name: string | null;
    switched_off_reason: string | null;
    in_store: number;
    sales: string;
    receipts: number;
    mismatches: number;
    pos_status: string | null;
    pos_alerts: number;
    open_alerts: number;
    last_off_at: Date | string | null;
    last_off_by_name: string | null;
    last_off_reason: string | null;
    last_on_at: Date | string | null;
    random_checked: number;
    baskets_7d: number;
  }>(sql`
    SELECT b.id, b.name, b.code, b.skipa_enabled, b.switched_off_at, u.name AS switched_off_by_name,
           b.switched_off_reason,
           (SELECT count(*)::int FROM shopping_sessions s
             WHERE s.branch_id = b.id AND s.status IN ('active', 'checkout')
               AND s.last_activity_at >= ${ts(new Date(now.getTime() - 30 * 60_000))}) AS in_store,
           (SELECT coalesce(sum(total_kobo), 0) FROM orders o
             WHERE o.branch_id = b.id AND o.paid_at >= ${ts(day.start)}
               AND o.paid_at < ${ts(day.endExclusive)}
               AND o.status NOT IN ('created', 'pending', 'failed')) AS sales,
           (SELECT count(*)::int FROM orders o
             WHERE o.branch_id = b.id AND o.paid_at >= ${ts(day.start)}
               AND o.paid_at < ${ts(day.endExclusive)}
               AND o.status NOT IN ('created', 'pending', 'failed')) AS receipts,
           (SELECT count(*)::int FROM exit_checks e
             WHERE e.branch_id = b.id AND e.result = 'mismatch'
               AND e.completed_at >= ${ts(day.start)}
               AND e.completed_at < ${ts(day.endExclusive)}) AS mismatches,
           pc.status AS pos_status,
           (SELECT count(*)::int FROM alerts a
             WHERE a.organisation_id = b.organisation_id AND a.status = 'open'
               AND a.code LIKE 'POS-%' AND (a.branch_id IS NULL OR a.branch_id = b.id)) AS pos_alerts,
           (SELECT count(*)::int FROM alerts a
             WHERE a.organisation_id = b.organisation_id AND a.status = 'open'
               AND a.branch_id = b.id) AS open_alerts,
           so.occurred_at AS last_off_at, su.name AS last_off_by_name, so.reason AS last_off_reason,
           (SELECT min(al.occurred_at) FROM audit.audit_log al
             WHERE al.organisation_id = b.organisation_id AND al.target_type = 'branch'
               AND al.target_id = b.id AND al.action = 'branch.switch_on'
               AND al.occurred_at > so.occurred_at) AS last_on_at,
           (SELECT count(*)::int FROM exit_checks e
             WHERE e.branch_id = b.id AND e.random_check
               AND e.completed_at >= ${ts(week)}) AS random_checked,
           (SELECT count(*)::int FROM orders o
             WHERE o.branch_id = b.id AND o.paid_at >= ${ts(week)}
               AND o.status NOT IN ('created', 'pending', 'failed')) AS baskets_7d
      FROM branches b
      LEFT JOIN users u ON u.id = b.switched_off_by
      LEFT JOIN LATERAL (
        SELECT al.occurred_at, al.actor_id, al.reason FROM audit.audit_log al
         WHERE al.organisation_id = b.organisation_id AND al.target_type = 'branch'
           AND al.target_id = b.id AND al.action = 'branch.switch_off'
         ORDER BY al.occurred_at DESC LIMIT 1) so ON true
      LEFT JOIN users su ON su.id = so.actor_id
      LEFT JOIN pos_connections pc ON pc.organisation_id = b.organisation_id
     WHERE b.organisation_id = ${scope.organisationId}::uuid AND b.status <> 'ended'
       AND ${scope.branchIds === null ? sql`true` : sql`b.id = ANY(${uuids(scope.branchIds)})`}
     ORDER BY b.name`);
  return result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    skipaStatus: r.skipa_enabled ? ('on' as const) : ('off' as const),
    switchedOffAt:
      r.skipa_enabled || r.switched_off_at === null
        ? null
        : new Date(r.switched_off_at).toISOString(),
    switchedOffByName: r.skipa_enabled ? null : r.switched_off_by_name,
    switchedOffReason: r.skipa_enabled ? null : r.switched_off_reason,
    shoppersInStore: r.in_store,
    salesKobo: Number(r.sales),
    receipts: r.receipts,
    mismatches: r.mismatches,
    posSync:
      r.pos_status === null || r.pos_status === 'disabled'
        ? ('not_connected' as const)
        : r.pos_status === 'failing' || r.pos_alerts > 0
          ? ('failing' as const)
          : ('ok' as const),
    openAlerts: r.open_alerts,
    lastSwitch:
      r.last_off_at === null
        ? null
        : {
            offAt: new Date(r.last_off_at).toISOString(),
            onAt: r.last_on_at === null ? null : new Date(r.last_on_at).toISOString(),
            byName: r.last_off_by_name,
            reason: r.last_off_reason,
          },
    randomChecks7d: { checked: r.random_checked, baskets: r.baskets_7d },
  }));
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
    branch_id: string | null;
    branch_name: string | null;
  }>(sql`
    SELECT a.id, a.severity, a.code, a.title, a.body, a.link_path, a.status, a.occurrences,
           a.first_seen_at, a.last_seen_at, a.branch_id, b.name AS branch_name
      FROM alerts a LEFT JOIN branches b ON b.id = a.branch_id
     WHERE a.status = 'open' AND ${
       scope.organisationId === null
         ? sql`a.scope = 'platform' AND a.severity IN ('critical', 'high')`
         : sql`a.scope IN ('organisation', 'branch')
               AND a.organisation_id = ${scope.organisationId}::uuid
               AND (${scope.branchIds === null} OR a.branch_id IS NULL
                    OR a.branch_id = ANY(${uuids(scope.branchIds ?? [])}))`
     }
     ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'store' THEN 2
                              WHEN 'medium' THEN 3 ELSE 4 END, a.last_seen_at DESC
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
    branchId: r.branch_id,
    branchName: r.branch_name,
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

/**
 * The admin overview's store rows and error rate (gaps 74, 75): shopper app errors per 100
 * check-ins today, platform-wide and per store, branches live, shoppers in store now, sales today.
 */
export async function platformToday(tx: Tx, day: Range, now: Date) {
  const inDay = (column: string) =>
    sql`${sql.raw(column)} >= ${ts(day.start)} AND ${sql.raw(column)} < ${ts(day.endExclusive)}`;
  const totals = await tx.execute<{ errors: number; sessions: number }>(sql`
    SELECT (SELECT count(*)::int FROM error_events WHERE app = 'shopper' AND ${inDay('occurred_at')})
             AS errors,
           (SELECT count(*)::int FROM shopping_sessions WHERE ${inDay('started_at')}) AS sessions`);
  const stores = await tx.execute<{
    id: string;
    name: string;
    status: string;
    branches_live: number;
    in_store: number;
    sales: string;
    errors: number;
    sessions: number;
  }>(sql`
    SELECT o.id, o.name, o.status,
           (SELECT count(*)::int FROM branches b WHERE b.organisation_id = o.id
               AND b.status = 'live' AND b.skipa_enabled) AS branches_live,
           (SELECT count(*)::int FROM shopping_sessions s WHERE s.organisation_id = o.id
               AND s.status IN ('active', 'checkout')
               AND s.last_activity_at >= ${ts(new Date(now.getTime() - 30 * 60_000))}) AS in_store,
           (SELECT coalesce(sum(x.total_kobo), 0) FROM orders x WHERE x.organisation_id = o.id
               AND ${inDay('x.paid_at')} AND x.status NOT IN ('created', 'pending', 'failed')) AS sales,
           (SELECT count(*)::int FROM error_events e WHERE e.organisation_id = o.id
               AND e.app = 'shopper' AND ${inDay('e.occurred_at')}) AS errors,
           (SELECT count(*)::int FROM shopping_sessions s WHERE s.organisation_id = o.id
               AND ${inDay('s.started_at')}) AS sessions
      FROM organisations o WHERE o.status <> 'ended' ORDER BY o.name`);
  return {
    errors: totals.rows[0]?.errors ?? 0,
    sessions: totals.rows[0]?.sessions ?? 0,
    stores: stores.rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      branchesLive: r.branches_live,
      shoppersInStore: r.in_store,
      salesTodayKobo: Number(r.sales),
      errors: r.errors,
      sessions: r.sessions,
    })),
  };
}

// ---- who is in the store now and the activity feed (SD-Live, gaps 5 and 6) ----------------------

type LiveScope = { organisationId: string; branchIds: readonly string[] | null };
const inScope = (scope: LiveScope, alias: string) =>
  sql`${sql.raw(alias)}.organisation_id = ${scope.organisationId}::uuid AND (${scope.branchIds === null}
      OR ${sql.raw(alias)}.branch_id = ANY(${uuids(scope.branchIds ?? [])}))`;

/** Open sessions active since `activeSince` (the live view's 30 minutes), longest in store first. */
export async function shoppersNow(tx: Tx, scope: LiveScope, activeSince: Date, limit: number) {
  const result = await tx.execute<{
    id: string;
    branch_id: string;
    branch_name: string;
    shopper_id: string | null;
    status: 'active' | 'checkout';
    cart_item_count: number;
    cart_value_kobo: string;
    started_at: Date | string;
    last_activity_at: Date | string;
    total: number;
  }>(sql`
    SELECT s.id, s.branch_id, b.name AS branch_name, s.shopper_id, s.status, s.cart_item_count,
           s.cart_value_kobo, s.started_at, s.last_activity_at, count(*) OVER ()::int AS total
      FROM shopping_sessions s JOIN branches b ON b.id = s.branch_id
     WHERE ${inScope(scope, 's')} AND s.status IN ('active', 'checkout')
       AND s.last_activity_at >= ${ts(activeSince)}
     ORDER BY s.started_at, s.id
     LIMIT ${limit}`);
  return result.rows;
}

export type ActivityKind = 'check_in' | 'paid' | 'exit_check' | 'refund_requested' | 'ticket';
export type ActivityRow = {
  id: string;
  kind: ActivityKind;
  at: Date | string;
  branch_id: string;
  branch_name: string;
  organisation_id: string;
  shopper_id: string | null;
  amount_kobo: string | null;
  reference: string | null;
  detail: string | null;
};

/**
 * The newest events since `since`: check-ins, paid orders (with how they were paid), finished exit
 * checks, refund requests and new tickets. Each names its kind and figures; the app writes the line.
 */
export async function activity(tx: Tx, scope: LiveScope, since: Date, limit: number) {
  const result = await tx.execute<ActivityRow>(sql`
    SELECT x.*, b.name AS branch_name FROM (
      SELECT s.id, 'check_in' AS kind, s.started_at AS at, s.branch_id, s.organisation_id,
             s.shopper_id, NULL::bigint AS amount_kobo, NULL::text AS reference,
             s.entry_point AS detail
        FROM shopping_sessions s
       WHERE ${inScope(scope, 's')} AND s.started_at >= ${ts(since)}
      UNION ALL
      SELECT o.id, 'paid', o.paid_at, o.branch_id, o.organisation_id, o.shopper_id, o.total_kobo,
             o.order_number,
             (SELECT coalesce(a.channel_paid, a.channel_requested) FROM payment_attempts a
               WHERE a.order_id = o.id AND a.status = 'success'
               ORDER BY a.paid_at DESC NULLS LAST LIMIT 1)
        FROM orders o
       WHERE ${inScope(scope, 'o')} AND o.paid_at >= ${ts(since)}
         AND o.status NOT IN ('created', 'pending', 'failed')
      UNION ALL
      SELECT e.id, 'exit_check', e.completed_at, e.branch_id, e.organisation_id, o.shopper_id,
             o.total_kobo, o.order_number, e.result
        FROM exit_checks e LEFT JOIN orders o ON o.id = e.order_id
       WHERE ${inScope(scope, 'e')} AND e.completed_at >= ${ts(since)} AND e.result IS NOT NULL
      UNION ALL
      SELECT r.id, 'refund_requested', r.created_at, r.branch_id, r.organisation_id,
             o.shopper_id, r.amount_kobo, o.order_number, r.reason
        FROM refunds r JOIN orders o ON o.id = r.order_id
       WHERE ${inScope(scope, 'r')} AND r.created_at >= ${ts(since)}
      UNION ALL
      SELECT t.id, 'ticket', t.created_at, t.branch_id, t.organisation_id, t.shopper_id,
             NULL, t.ticket_number, t.category
        FROM support_tickets t
       WHERE ${inScope(scope, 't')} AND t.created_at >= ${ts(since)}
    ) x JOIN branches b ON b.id = x.branch_id
    ORDER BY x.at DESC, x.id DESC
    LIMIT ${limit}`);
  return result.rows;
}
