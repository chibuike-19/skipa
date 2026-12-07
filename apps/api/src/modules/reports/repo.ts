// Reports (PRD 13.3, 13.4, AN-10): SQL over our own tables, bucketed in WAT, never from the
// analytics tool. This module only reads, except for its own tables loss_baselines and loss_counts.
import { sql, type SQL } from 'drizzle-orm';

import { lossBaselines, lossCounts } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type Granularity = 'hour' | 'day' | 'week';
export interface Scope {
  /** null: the whole platform. */
  organisationId: string | null;
  /** null: every branch in scope. */
  branchIds: readonly string[] | null;
}
export interface Window {
  start: Date;
  endExclusive: Date;
  granularity: Granularity;
}
export interface Point {
  x: string;
  key: string;
  y: number;
}

const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** The bucket label of a time column, in WAT: '2026-12-02', or '2026-12-02T14:00' by hour. */
function bucket(column: SQL, w: Window): SQL {
  const format = w.granularity === 'hour' ? 'YYYY-MM-DD"T"HH24:00' : 'YYYY-MM-DD';
  return sql`to_char(date_trunc(${w.granularity}::text, ${column} AT TIME ZONE 'Africa/Lagos'), ${format}::text)`;
}

export function within(column: SQL, w: Window): SQL {
  return sql`${column} >= ${ts(w.start)} AND ${column} < ${ts(w.endExclusive)}`;
}

export function scoped(s: Scope, orgColumn: SQL, branchColumn: SQL | null): SQL {
  const org = s.organisationId === null ? sql`true` : sql`${orgColumn} = ${s.organisationId}::uuid`;
  const branch =
    s.branchIds === null || branchColumn === null
      ? sql`true`
      : sql`${branchColumn} = ANY(${`{${s.branchIds.join(',')}}`}::uuid[])`;
  return sql`${org} AND ${branch}`;
}

async function points(tx: Tx, query: SQL): Promise<Point[]> {
  const result = await tx.execute<{ x: string; key: string; y: string | number }>(query);
  return result.rows.map((r) => ({ x: r.x, key: r.key, y: Number(r.y) }));
}

export async function numbers(tx: Tx, query: SQL): Promise<Record<string, number | null>> {
  const result = await tx.execute<Record<string, string | number | null>>(query);
  const row = result.rows[0] ?? {};
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, v === null ? null : Number(v)]),
  );
}

export const PAID = sql`o.status NOT IN ('created', 'pending', 'failed')`;

// ---- store reports (13.3) --------------------------------------------------------------------------

export async function traffic(tx: Tx, s: Scope, w: Window) {
  const where = sql`${scoped(s, sql`organisation_id`, sql`branch_id`)} AND ${within(sql`started_at`, w)}`;
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`started_at`, w)} AS x, 'sessions' AS key, count(*) AS y
            FROM shopping_sessions WHERE ${where} GROUP BY 1
          UNION ALL
          SELECT ${bucket(sql`started_at`, w)}, 'visitors', count(DISTINCT device_id)
            FROM shopping_sessions WHERE ${where} GROUP BY 1`,
    ),
    totals: await numbers(
      tx,
      sql`SELECT count(*) AS sessions, count(DISTINCT device_id) AS visitors
            FROM shopping_sessions WHERE ${where}`,
    ),
  };
}

export async function funnel(tx: Tx, s: Scope, w: Window) {
  const steps = sql`
    WITH s AS (
      SELECT ${bucket(sql`ss.started_at`, w)} AS x,
             EXISTS (SELECT 1 FROM analytics.events e WHERE e.session_id = ss.id
                       AND e.event_name = 'product_scanned') AS scanned,
             EXISTS (SELECT 1 FROM analytics.events e WHERE e.session_id = ss.id
                       AND e.event_name = 'checkout_started') AS checkout,
             EXISTS (SELECT 1 FROM orders o WHERE o.session_id = ss.id AND ${PAID}) AS paid,
             EXISTS (SELECT 1 FROM orders o WHERE o.session_id = ss.id AND o.exited_at IS NOT NULL)
               AS exited
        FROM shopping_sessions ss
       WHERE ${scoped(s, sql`ss.organisation_id`, sql`ss.branch_id`)}
         AND ${within(sql`ss.started_at`, w)})`;
  return {
    points: await points(
      tx,
      sql`${steps}
          SELECT x, k.key, count(*) FILTER (WHERE k.hit) AS y
            FROM s CROSS JOIN LATERAL (VALUES ('sessions', true), ('scanned', s.scanned),
                   ('checkout', s.checkout), ('paid', s.paid), ('exited', s.exited)) AS k(key, hit)
           GROUP BY 1, 2`,
    ),
    totals: {},
  };
}

export async function sales(tx: Tx, s: Scope, w: Window) {
  const where = sql`${scoped(s, sql`o.organisation_id`, sql`o.branch_id`)} AND ${within(sql`o.paid_at`, w)} AND ${PAID}`;
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`o.paid_at`, w)} AS x, k.key, k.y
            FROM orders o, LATERAL (VALUES ('receipts', 1::bigint), ('sales_kobo', o.total_kobo)) AS k(key, y)
           WHERE ${where}`,
    ).then(sumPoints),
    totals: {},
  };
}

/** Rows of one point per order and metric, summed per bucket. */
function sumPoints(rows: Point[]): Point[] {
  const sums = new Map<string, Point>();
  for (const r of rows) {
    const id = `${r.x}|${r.key}`;
    const p = sums.get(id);
    if (p) p.y += r.y;
    else sums.set(id, { ...r });
  }
  return [...sums.values()];
}

export async function products(tx: Tx, s: Scope, w: Window) {
  const where = sql`${scoped(s, sql`o.organisation_id`, sql`o.branch_id`)} AND ${within(sql`o.paid_at`, w)} AND ${PAID}`;
  const top = await tx.execute<{
    product_id: string;
    name: string;
    quantity: string;
    sales: string;
  }>(
    sql`SELECT i.product_id, max(i.name) AS name, sum(i.quantity) AS quantity,
               sum(i.line_total_kobo) AS sales
          FROM order_items i JOIN orders o ON o.id = i.order_id
         WHERE ${where}
         GROUP BY i.product_id ORDER BY sum(i.quantity) DESC, max(i.name) LIMIT 10`,
  );
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`o.paid_at`, w)} AS x, 'items_sold' AS key, sum(i.quantity) AS y
            FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${where} GROUP BY 1`,
    ),
    totals: {
      top: top.rows.map((r) => ({
        productId: r.product_id,
        name: r.name,
        quantity: Number(r.quantity),
        salesKobo: Number(r.sales),
      })),
    },
  };
}

export async function exitLoss(tx: Tx, s: Scope, w: Window) {
  const where = sql`${scoped(s, sql`organisation_id`, sql`branch_id`)} AND ${within(sql`completed_at`, w)}`;
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`completed_at`, w)} AS x, k.key, count(*) FILTER (WHERE k.hit) AS y
            FROM exit_checks c CROSS JOIN LATERAL (VALUES ('checks', true),
                   ('flagged', c.decision = 'flagged'), ('random', c.random_check),
                   ('mismatches', c.result = 'mismatch')) AS k(key, hit)
           WHERE ${where} GROUP BY 1, 2`,
    ),
    totals: {},
  };
}

export async function payments(tx: Tx, s: Scope, w: Window) {
  const where = sql`${scoped(s, sql`o.organisation_id`, sql`o.branch_id`)} AND ${within(sql`a.created_at`, w)}`;
  const byChannel = await tx.execute<{ channel: string; succeeded: string; failed: string }>(
    sql`SELECT a.channel_requested AS channel,
               count(*) FILTER (WHERE a.status = 'success') AS succeeded,
               count(*) FILTER (WHERE a.status IN ('failed', 'abandoned')) AS failed
          FROM payment_attempts a JOIN orders o ON o.id = a.order_id WHERE ${where}
         GROUP BY 1 ORDER BY 1`,
  );
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`a.created_at`, w)} AS x, k.key, count(*) FILTER (WHERE k.hit) AS y
            FROM payment_attempts a JOIN orders o ON o.id = a.order_id
            CROSS JOIN LATERAL (VALUES ('succeeded', a.status = 'success'),
                   ('failed', a.status IN ('failed', 'abandoned'))) AS k(key, hit)
           WHERE ${where} GROUP BY 1, 2`,
    ),
    totals: {
      ...(await numbers(
        tx,
        sql`SELECT round(avg(extract(epoch FROM a.verified_at - a.created_at))
                     FILTER (WHERE a.status = 'success' AND a.verified_at IS NOT NULL)) AS avg_confirm_s
              FROM payment_attempts a JOIN orders o ON o.id = a.order_id WHERE ${where}`,
      )),
      byChannel: byChannel.rows.map((r) => ({
        channel: r.channel,
        succeeded: Number(r.succeeded),
        failed: Number(r.failed),
      })),
    },
  };
}

export async function shoppers(tx: Tx, s: Scope, w: Window) {
  const where = sql`${scoped(s, sql`o.organisation_id`, sql`o.branch_id`)} AND ${within(sql`o.paid_at`, w)} AND ${PAID}`;
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`o.paid_at`, w)} AS x,
                 CASE WHEN o.shopper_id IS NULL THEN 'guest' ELSE 'registered' END AS key,
                 count(*) AS y
            FROM orders o WHERE ${where} GROUP BY 1, 2`,
    ),
    totals: {},
  };
}

export async function support(tx: Tx, s: Scope, w: Window) {
  const scope = scoped(s, sql`organisation_id`, sql`branch_id`);
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`created_at`, w)} AS x, 'tickets' AS key, count(*) AS y
            FROM support_tickets WHERE ${scope} AND ${within(sql`created_at`, w)} GROUP BY 1
          UNION ALL
          SELECT ${bucket(sql`resolved_at`, w)}, 'resolved', count(*)
            FROM support_tickets WHERE ${scope} AND ${within(sql`resolved_at`, w)} GROUP BY 1`,
    ),
    totals: await numbers(
      tx,
      sql`SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY
                   extract(epoch FROM first_replied_at - created_at) / 60)::numeric, 1)
                   AS median_first_reply_min,
                 count(*) FILTER (WHERE status <> 'resolved') AS open
            FROM support_tickets WHERE ${scope} AND ${within(sql`created_at`, w)}`,
    ),
  };
}

// ---- platform reports (13.4) -----------------------------------------------------------------------

export const ALL: Scope = { organisationId: null, branchIds: null };

async function eventCounts(tx: Tx, w: Window, names: Record<string, string>) {
  const keys = Object.entries(names);
  return points(
    tx,
    sql`SELECT ${bucket(sql`occurred_at`, w)} AS x, k.key, count(*) AS y
          FROM analytics.events e
          JOIN (VALUES ${sql.join(
            keys.map(([event, key]) => sql`(${event}::text, ${key}::text)`),
            sql`, `,
          )}) AS k(event, key) ON k.event = e.event_name
         WHERE ${within(sql`e.occurred_at`, w)}
         GROUP BY 1, 2`,
  );
}

export async function growth(tx: Tx, w: Window) {
  return {
    points: [
      ...(await points(
        tx,
        sql`SELECT ${bucket(sql`created_at`, w)} AS x, 'devices' AS key, count(*) AS y
              FROM devices WHERE ${within(sql`created_at`, w)} GROUP BY 1`,
      )),
      ...(await eventCounts(tx, w, { registration_completed: 'registrations' })),
    ],
    totals: await numbers(
      tx,
      sql`SELECT (SELECT count(*) FROM organisations WHERE status = 'live') AS stores_live,
                 (SELECT count(*) FROM branches WHERE status = 'live') AS branches_live`,
    ),
  };
}

export async function engagement(tx: Tx, w: Window) {
  return traffic(tx, ALL, w);
}

export async function conversion(tx: Tx, w: Window) {
  const sessions = await traffic(tx, ALL, w);
  const paid = await points(
    tx,
    sql`SELECT ${bucket(sql`o.paid_at`, w)} AS x, 'paid' AS key, count(*) AS y
          FROM orders o WHERE ${within(sql`o.paid_at`, w)} AND ${PAID} GROUP BY 1`,
  );
  return { points: [...sessions.points.filter((p) => p.key === 'sessions'), ...paid], totals: {} };
}

export async function revenue(tx: Tx, w: Window) {
  return {
    points: sumPoints(
      await points(
        tx,
        sql`SELECT ${bucket(sql`o.paid_at`, w)} AS x, k.key, k.y
              FROM orders o, LATERAL (VALUES ('sales_kobo', o.total_kobo),
                   ('skipa_fee_kobo', o.platform_fee_kobo)) AS k(key, y)
             WHERE ${within(sql`o.paid_at`, w)} AND ${PAID}`,
      ),
    ),
    totals: {},
  };
}

export async function productHealth(tx: Tx, w: Window) {
  return {
    points: [
      ...(await payments(tx, ALL, w)).points,
      ...(await points(
        tx,
        sql`SELECT ${bucket(sql`updated_at`, w)} AS x, 'posting_failures' AS key, count(*) AS y
              FROM pos_postings WHERE status = 'dead' AND ${within(sql`updated_at`, w)} GROUP BY 1`,
      )),
      ...(await eventCounts(tx, w, { exit_device_offline: 'exit_offline' })),
    ],
    totals: {},
  };
}

/** Sales per store: one series per store, named by the store. */
export async function storeComparison(tx: Tx, w: Window) {
  return {
    points: await points(
      tx,
      sql`SELECT ${bucket(sql`o.paid_at`, w)} AS x, og.name AS key, sum(o.total_kobo) AS y
            FROM orders o JOIN organisations og ON og.id = o.organisation_id
           WHERE ${within(sql`o.paid_at`, w)} AND ${PAID}
           GROUP BY 1, 2`,
    ),
    totals: {},
  };
}

export async function skipaHome(tx: Tx, w: Window) {
  return {
    points: await eventCounts(tx, w, {
      skipa_home_viewed: 'home_views',
      store_search_performed: 'searches',
      store_switched: 'store_switches',
    }),
    totals: {},
  };
}

export async function platformLoss(tx: Tx, w: Window) {
  return {
    points: [
      ...(await exitLoss(tx, ALL, w)).points.filter((p) => p.key === 'mismatches'),
      ...(await points(
        tx,
        sql`SELECT ${bucket(sql`(week_start::timestamp AT TIME ZONE 'Africa/Lagos')`, w)} AS x,
                   'loss_kobo' AS key, sum(loss_kobo) AS y
              FROM loss_counts
             WHERE ${within(sql`(week_start::timestamp AT TIME ZONE 'Africa/Lagos')`, w)}
             GROUP BY 1`,
      )),
    ],
    totals: {},
  };
}

// ---- loss baselines and counts (SD-07, CT-08, D-21) ------------------------------------------------

/** The organisation's plan and whether the category is its own. */
export async function lossContext(tx: Tx, organisationId: string, categoryId: string | null) {
  const result = await tx.execute<{ plan: string; category_ok: boolean }>(sql`
    SELECT o.plan,
           (${categoryId}::uuid IS NOT NULL AND EXISTS (
              SELECT 1 FROM categories c WHERE c.id = ${categoryId}::uuid
                AND (c.organisation_id = o.id OR c.organisation_id IS NULL))) AS category_ok
      FROM organisations o WHERE o.id = ${organisationId}`);
  const r = result.rows[0];
  return r ? { plan: r.plan, categoryOk: r.category_ok } : undefined;
}

export async function insertBaseline(tx: Tx, row: typeof lossBaselines.$inferInsert) {
  await tx.insert(lossBaselines).values(row);
}

/** What Skipa sold of a category at a branch in a week (the loss rate's denominator). */
export async function skipaSales(
  tx: Tx,
  branchId: string,
  categoryId: string,
  week: { start: Date; endExclusive: Date },
) {
  const result = await tx.execute<{ total: string }>(sql`
    SELECT coalesce(sum(i.line_total_kobo), 0) AS total
      FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE o.branch_id = ${branchId} AND i.category_id = ${categoryId}
       AND ${within(sql`o.paid_at`, { ...week, granularity: 'day' })} AND ${PAID}`);
  return Number(result.rows[0]?.total ?? 0);
}

/** False when a count for this branch, category and week already exists. */
export async function insertCount(tx: Tx, row: typeof lossCounts.$inferInsert) {
  const created = await tx
    .insert(lossCounts)
    .values(row)
    .onConflictDoNothing()
    .returning({ id: lossCounts.id });
  return created.length === 1;
}

/**
 * Per branch and category in scope, the weeks' counts and the latest baseline, for the loss report
 * (weeks from `firstWeek` to `lastWeek`).
 */
export async function lossRows(tx: Tx, s: Scope, firstWeek: string, lastWeek: string) {
  const result = await tx.execute<{
    organisation_name: string;
    branch_id: string;
    branch_name: string;
    category_id: string;
    category_name: string;
    week_start: string | null;
    loss_kobo: string | null;
    skipa_sales_kobo: string | null;
    baseline_loss: string | null;
    baseline_sales: string | null;
    margin_bps: number | null;
  }>(sql`
    WITH keys AS (
      SELECT branch_id, category_id FROM loss_counts
       WHERE ${scoped(s, sql`organisation_id`, sql`branch_id`)}
         AND week_start BETWEEN ${firstWeek}::date AND ${lastWeek}::date
      UNION
      SELECT branch_id, category_id FROM loss_baselines
       WHERE ${scoped(s, sql`organisation_id`, sql`branch_id`)})
    SELECT og.name AS organisation_name, k.branch_id, b.name AS branch_name, k.category_id,
           c.name AS category_name,
           lc.week_start::text AS week_start, lc.loss_kobo, lc.skipa_sales_kobo,
           bl.loss_kobo AS baseline_loss, bl.sales_kobo AS baseline_sales,
           bl.agreed_margin_bps AS margin_bps
      FROM keys k
      JOIN branches b ON b.id = k.branch_id
      JOIN organisations og ON og.id = b.organisation_id
      JOIN categories c ON c.id = k.category_id
      LEFT JOIN loss_counts lc ON lc.branch_id = k.branch_id AND lc.category_id = k.category_id
           AND lc.week_start BETWEEN ${firstWeek}::date AND ${lastWeek}::date
      LEFT JOIN LATERAL (
        SELECT loss_kobo, sales_kobo, agreed_margin_bps FROM loss_baselines x
         WHERE x.branch_id = k.branch_id AND x.category_id = k.category_id
         ORDER BY x.created_at DESC LIMIT 1) bl ON true
     ORDER BY og.name, b.name, c.name, lc.week_start`);
  const n = (v: string | null) => (v === null ? null : Number(v));
  return result.rows.map((r) => ({
    organisationName: r.organisation_name,
    branchId: r.branch_id,
    branchName: r.branch_name,
    categoryId: r.category_id,
    categoryName: r.category_name,
    weekStart: r.week_start,
    lossKobo: n(r.loss_kobo),
    skipaSalesKobo: n(r.skipa_sales_kobo),
    baseline:
      r.baseline_loss === null || r.baseline_sales === null
        ? null
        : {
            lossKobo: Number(r.baseline_loss),
            salesKobo: Number(r.baseline_sales),
            agreedMarginBps: r.margin_bps ?? 300,
          },
  }));
}

/** Pilot organisations (weekly loss email, D-21). */
export async function pilotOrganisations(tx: Tx) {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT id FROM organisations WHERE plan = 'pilot' AND status = 'live' ORDER BY id`);
  return result.rows.map((r) => r.id);
}

/**
 * A week of exit checks for the pilot loss email (SD-07): flagged baskets, mismatches, flagged
 * checks left unfinished (abandoned) and by how many checkers, and checker signals raised (EX-08).
 */
export async function weekExitFigures(
  tx: Tx,
  organisationId: string,
  range: { start: Date; endExclusive: Date },
) {
  const from = sql`${range.start.toISOString()}::timestamptz`;
  const to = sql`${range.endExclusive.toISOString()}::timestamptz`;
  const result = await tx.execute<{
    flagged: number;
    mismatches: number;
    skipped: number;
    skipped_by: number;
    signals: number;
  }>(sql`
    SELECT
      count(*) FILTER (WHERE c.decision = 'flagged')::int AS flagged,
      count(*) FILTER (WHERE c.result = 'mismatch')::int AS mismatches,
      count(*) FILTER (WHERE c.result = 'abandoned')::int AS skipped,
      count(DISTINCT c.checker_user_id) FILTER (WHERE c.result = 'abandoned')::int AS skipped_by,
      (SELECT count(*)::int FROM checker_signals s WHERE s.organisation_id = ${organisationId}
          AND s.created_at >= ${from} AND s.created_at < ${to}) AS signals
      FROM exit_checks c
     WHERE c.organisation_id = ${organisationId}
       AND c.started_at >= ${from} AND c.started_at < ${to}`);
  const r = result.rows[0];
  return {
    flagged: r?.flagged ?? 0,
    mismatches: r?.mismatches ?? 0,
    skipped: r?.skipped ?? 0,
    skippedBy: r?.skipped_by ?? 0,
    signals: r?.signals ?? 0,
  };
}

export async function organisationNameOf(tx: Tx, organisationId: string) {
  const result = await tx.execute<{ name: string }>(
    sql`SELECT name FROM organisations WHERE id = ${organisationId}`,
  );
  return result.rows[0]?.name ?? 'your store';
}
