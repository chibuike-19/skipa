// Report breakdowns the analytics pages show beside each chart (frontend gaps 52–59, 91–95): lists
// and extra figures in a report's `totals`. Reads only, like repo.ts. Numbers are snake_case,
// lists camelCase, as in the reports' other totals.
import { weekStartOf } from '@skipa/domain/reports';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';
import { sql, type SQL } from 'drizzle-orm';

import type { Tx } from '../../platform/db.ts';
import { numbers, PAID, scoped, within, type Scope, type Window } from './repo.ts';

type Totals = Record<string, unknown>;
type Cell = string | number | boolean | null;

async function rows<T extends Record<string, Cell>>(tx: Tx, query: SQL): Promise<T[]> {
  return (await tx.execute<T>(query)).rows as T[];
}

const num = (v: Cell): number => Number(v ?? 0);
const orNull = (v: Cell): number | null => (v === null ? null : Number(v));
/** a / b to 4 decimals, null when b is 0. */
const rate = (a: number, b: number): number | null =>
  b === 0 ? null : Math.round((a / b) * 10_000) / 10_000;

/** The window's first and last WAT day. */
function days(w: Window): { from: WatDate; to: WatDate } {
  return { from: watDate(w.start), to: watDate(new Date(w.endExclusive.getTime() - 1)) };
}

// ---- store reports ---------------------------------------------------------------------------------

/** Gap 52: check-ins by the QR sign they started from (null: Skipa home or a resumed session). */
export async function traffic(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const byQr = await rows<{ location: string | null; sessions: string }>(
    tx,
    sql`SELECT q.location_label AS location, count(*) AS sessions
          FROM shopping_sessions ss LEFT JOIN qr_codes q ON q.id = ss.qr_code_id
         WHERE ${scoped(s, sql`ss.organisation_id`, sql`ss.branch_id`)}
           AND ${within(sql`ss.started_at`, w)}
         GROUP BY 1 ORDER BY 2 DESC, 1 NULLS LAST`,
  );
  return { byQrLocation: byQr.map((r) => ({ location: r.location, sessions: num(r.sessions) })) };
}

/**
 * Gap 53: why carts stopped (sessions with items that ended unpaid, by end reason and the last
 * screen seen), and visitors new to the store against those who had checked in before.
 */
export async function funnel(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const where = sql`${scoped(s, sql`ss.organisation_id`, sql`ss.branch_id`)}
    AND ${within(sql`ss.started_at`, w)}`;
  const stopped = sql`ss.cart_item_count > 0 AND ss.ended_at IS NOT NULL
    AND ss.end_reason IS DISTINCT FROM 'paid'
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id = ss.id AND ${PAID})`;
  const reasons = await rows<{ reason: string; sessions: string }>(
    tx,
    sql`SELECT coalesce(ss.end_reason, 'unknown') AS reason, count(*) AS sessions
          FROM shopping_sessions ss WHERE ${where} AND ${stopped}
         GROUP BY 1 ORDER BY 2 DESC, 1`,
  );
  const screens = await rows<{ screen: string; sessions: string }>(
    tx,
    sql`SELECT coalesce(ss.last_screen, 'unknown') AS screen, count(*) AS sessions
          FROM shopping_sessions ss WHERE ${where} AND ${stopped}
         GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`,
  );
  const visitors = await numbers(
    tx,
    sql`WITH v AS (SELECT DISTINCT ss.device_id, ss.organisation_id FROM shopping_sessions ss
                    WHERE ${where})
        SELECT count(*) FILTER (WHERE NOT seen) AS new_visitors,
               count(*) FILTER (WHERE seen) AS returning_visitors
          FROM (SELECT EXISTS (SELECT 1 FROM shopping_sessions p
                                WHERE p.device_id = v.device_id
                                  AND p.organisation_id = v.organisation_id
                                  AND p.started_at < ${w.start.toISOString()}::timestamptz) AS seen
                  FROM v) x`,
  );
  return {
    ...visitors,
    abandonReasons: reasons.map((r) => ({ reason: r.reason, sessions: num(r.sessions) })),
    abandonedAt: screens.map((r) => ({ screen: r.screen, sessions: num(r.sessions) })),
  };
}

/** Gap 54: sales by the category on the receipt line (refunds not deducted, as `sales_kobo`). */
export async function sales(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const byCategory = await rows<{
    category_id: string | null;
    category: string;
    sales: string;
    items: string;
  }>(
    tx,
    sql`SELECT i.category_id, i.category_name AS category, sum(i.line_total_kobo) AS sales,
               sum(i.quantity) AS items
          FROM order_items i JOIN orders o ON o.id = i.order_id
         WHERE ${scoped(s, sql`o.organisation_id`, sql`o.branch_id`)}
           AND ${within(sql`o.paid_at`, w)} AND ${PAID}
         GROUP BY 1, 2 ORDER BY 3 DESC, 2`,
  );
  return {
    byCategory: byCategory.map((r) => ({
      categoryId: r.category_id,
      category: r.category,
      salesKobo: num(r.sales),
      items: num(r.items),
    })),
  };
}

/** Gap 55: barcodes shoppers scanned that the store doesn't have, and ones not sold on Skipa. */
export async function products(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const where = sql`${scoped(s, sql`u.organisation_id`, sql`u.branch_id`)}
    AND ${within(sql`u.scanned_at`, w)}`;
  const notFound = await rows<{ barcode: string; scans: string; typed: boolean }>(
    tx,
    sql`SELECT u.barcode, count(*) AS scans, bool_or(u.typed) AS typed
          FROM unknown_barcodes u WHERE ${where} AND u.reason = 'not_found'
         GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`,
  );
  const notIncluded = await rows<{
    barcode: string;
    reason: string;
    name: string | null;
    scans: string;
  }>(
    tx,
    sql`SELECT u.barcode, u.reason, max(p.name) AS name, count(*) AS scans
          FROM unknown_barcodes u
          LEFT JOIN products p ON p.organisation_id = u.organisation_id AND p.barcode = u.barcode
         WHERE ${where} AND u.reason <> 'not_found'
         GROUP BY 1, 2 ORDER BY 4 DESC, 1 LIMIT 10`,
  );
  const counts = await numbers(
    tx,
    sql`SELECT count(*) FILTER (WHERE u.reason = 'not_found') AS not_found_scans,
               count(*) FILTER (WHERE u.reason <> 'not_found') AS not_included_scans
          FROM unknown_barcodes u WHERE ${where}`,
  );
  return {
    ...counts,
    notFound: notFound.map((r) => ({ barcode: r.barcode, scans: num(r.scans), typed: r.typed })),
    notIncluded: notIncluded.map((r) => ({
      barcode: r.barcode,
      reason: r.reason,
      productName: r.name,
      scans: num(r.scans),
    })),
  };
}

/** Gap 56: exit checks and mismatches by checker, and mismatches by the reason recorded. */
export async function exitLoss(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const where = sql`${scoped(s, sql`c.organisation_id`, sql`c.branch_id`)}
    AND ${within(sql`c.completed_at`, w)}`;
  const byChecker = await rows<{
    checker_id: string;
    name: string;
    checks: string;
    flagged: string;
    mismatches: string;
  }>(
    tx,
    sql`SELECT c.checker_user_id AS checker_id, u.name, count(*) AS checks,
               count(*) FILTER (WHERE c.decision = 'flagged') AS flagged,
               count(*) FILTER (WHERE c.result = 'mismatch') AS mismatches
          FROM exit_checks c JOIN users u ON u.id = c.checker_user_id
         WHERE ${where} GROUP BY 1, 2 ORDER BY 3 DESC, 2`,
  );
  const byReason = await rows<{ reason: string; mismatches: string }>(
    tx,
    sql`SELECT r AS reason, count(*) AS mismatches
          FROM exit_checks c CROSS JOIN LATERAL unnest(c.mismatch_reasons) AS r
         WHERE ${where} AND c.result = 'mismatch' AND r <> ''
         GROUP BY 1 ORDER BY 2 DESC, 1`,
  );
  return {
    byChecker: byChecker.map((r) => ({
      checkerId: r.checker_id,
      name: r.name,
      checks: num(r.checks),
      flagged: num(r.flagged),
      mismatches: num(r.mismatches),
      mismatchRate: rate(num(r.mismatches), num(r.checks)),
    })),
    byReason: byReason.map((r) => ({ reason: r.reason, mismatches: num(r.mismatches) })),
  };
}

/**
 * Gap 57: why payments failed (Paystack's gateway response; "Abandoned" when the shopper left), and
 * refunds paid and chargebacks opened in the period.
 */
export async function payments(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const reasons = await rows<{ reason: string; attempts: string }>(
    tx,
    sql`SELECT CASE WHEN a.status = 'abandoned' THEN 'Abandoned'
                    ELSE coalesce(nullif(trim(a.gateway_response), ''), 'No reason given') END AS reason,
               count(*) AS attempts
          FROM payment_attempts a JOIN orders o ON o.id = a.order_id
         WHERE ${scoped(s, sql`o.organisation_id`, sql`o.branch_id`)}
           AND ${within(sql`a.created_at`, w)} AND a.status IN ('failed', 'abandoned')
         GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10`,
  );
  const money = await numbers(
    tx,
    sql`SELECT
          (SELECT count(*) FROM refunds r WHERE ${scoped(s, sql`r.organisation_id`, sql`r.branch_id`)}
              AND r.status = 'paid' AND ${within(sql`r.paid_at`, w)}) AS refunds,
          (SELECT coalesce(sum(r.amount_kobo), 0) FROM refunds r
            WHERE ${scoped(s, sql`r.organisation_id`, sql`r.branch_id`)}
              AND r.status = 'paid' AND ${within(sql`r.paid_at`, w)}) AS refunds_kobo,
          (SELECT count(*) FROM disputes d JOIN orders o ON o.id = d.order_id
            WHERE ${scoped(s, sql`d.organisation_id`, sql`o.branch_id`)}
              AND ${within(sql`d.created_at`, w)}) AS chargebacks,
          (SELECT coalesce(sum(d.amount_kobo), 0) FROM disputes d JOIN orders o ON o.id = d.order_id
            WHERE ${scoped(s, sql`d.organisation_id`, sql`o.branch_id`)}
              AND ${within(sql`d.created_at`, w)}) AS chargebacks_kobo,
          (SELECT count(*) FROM disputes d JOIN orders o ON o.id = d.order_id
            WHERE ${scoped(s, sql`d.organisation_id`, sql`o.branch_id`)}
              AND d.status IN ('lost', 'accepted') AND ${within(sql`d.resolved_at`, w)})
            AS chargebacks_lost`,
  );
  return {
    ...money,
    failureReasons: reasons.map((r) => ({ reason: r.reason, attempts: num(r.attempts) })),
  };
}

/**
 * Gap 58: receipt ratings by score and the latest comments (lead, 7 Dec 2026: shown to the store
 * with the store label; `shopperId` is swapped for the label by the service and never sent).
 */
export async function shoppers(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const where = sql`${scoped(s, sql`r.organisation_id`, sql`r.branch_id`)}
    AND ${within(sql`r.rated_at`, w)} AND r.rating IS NOT NULL`;
  const scores = await rows<{ score: number; ratings: string }>(
    tx,
    sql`SELECT r.rating AS score, count(*) AS ratings FROM receipts r WHERE ${where} GROUP BY 1`,
  );
  const comments = await rows<{
    receipt_number: string;
    branch_name: string;
    score: number;
    comment: string;
    rated_at: string;
    shopper_id: string | null;
  }>(
    tx,
    sql`SELECT r.receipt_number, b.name AS branch_name, r.rating AS score, r.rating_comment AS comment,
               to_char(r.rated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS rated_at,
               o.shopper_id
          FROM receipts r JOIN orders o ON o.id = r.order_id JOIN branches b ON b.id = r.branch_id
         WHERE ${where} AND nullif(trim(r.rating_comment), '') IS NOT NULL
         ORDER BY r.rated_at DESC LIMIT 20`,
  );
  const count = new Map(scores.map((r) => [r.score, num(r.ratings)]));
  const byRating = [5, 4, 3, 2, 1].map((score) => ({ score, ratings: count.get(score) ?? 0 }));
  const total = byRating.reduce((n, r) => n + r.ratings, 0);
  const sum = byRating.reduce((n, r) => n + r.score * r.ratings, 0);
  return {
    ratings: total,
    average_rating: total === 0 ? null : Math.round((sum / total) * 10) / 10,
    byRating,
    comments: comments.map((r) => ({
      receiptNumber: r.receipt_number,
      branchName: r.branch_name,
      score: r.score,
      comment: r.comment,
      ratedAt: r.rated_at,
      shopperId: r.shopper_id,
    })),
  };
}

/** Gap 59: tickets by category, and tickets and first-reply time by branch. */
export async function support(tx: Tx, s: Scope, w: Window): Promise<Totals> {
  const where = sql`${scoped(s, sql`t.organisation_id`, sql`t.branch_id`)}
    AND ${within(sql`t.created_at`, w)}`;
  const byCategory = await rows<{ category: string; tickets: string }>(
    tx,
    sql`SELECT t.category, count(*) AS tickets FROM support_tickets t WHERE ${where}
         GROUP BY 1 ORDER BY 2 DESC, 1`,
  );
  const byBranch = await rows<{
    branch_id: string;
    branch_name: string;
    tickets: string;
    median: string | null;
  }>(
    tx,
    sql`SELECT t.branch_id, b.name AS branch_name, count(*) AS tickets,
               round(percentile_cont(0.5) WITHIN GROUP (ORDER BY
                 extract(epoch FROM t.first_replied_at - t.created_at) / 60)::numeric, 1) AS median
          FROM support_tickets t JOIN branches b ON b.id = t.branch_id
         WHERE ${where} GROUP BY 1, 2 ORDER BY 2`,
  );
  return {
    byCategory: byCategory.map((r) => ({ category: r.category, tickets: num(r.tickets) })),
    byBranch: byBranch.map((r) => ({
      branchId: r.branch_id,
      branchName: r.branch_name,
      tickets: num(r.tickets),
      medianFirstReplyMin: orNull(r.median),
    })),
  };
}

// ---- platform reports ------------------------------------------------------------------------------

/**
 * Gap 91: shoppers active in the period and across more than one store, and weekly cohorts by the
 * week of a registered shopper's first paid visit: how many paid again 1, 2, … weeks later.
 */
export async function growth(tx: Tx, w: Window): Promise<Totals> {
  const active = await numbers(
    tx,
    sql`SELECT count(DISTINCT o.shopper_id) AS active_shoppers,
               (SELECT count(*) FROM (SELECT o2.shopper_id FROM orders o2
                  WHERE o2.shopper_id IS NOT NULL AND ${within(sql`o2.paid_at`, w)}
                    AND o2.status NOT IN ('created', 'pending', 'failed')
                  GROUP BY 1 HAVING count(DISTINCT o2.organisation_id) > 1) x) AS cross_store_shoppers
          FROM orders o WHERE o.shopper_id IS NOT NULL AND ${within(sql`o.paid_at`, w)} AND ${PAID}`,
  );
  const { from, to } = days(w);
  const firstWeek = weekStartOf(from);
  const lastWeek = weekStartOf(to);
  const cells = await rows<{ cohort: string; since: number; shoppers: string }>(
    tx,
    sql`WITH paid AS (
          SELECT o.shopper_id,
                 date_trunc('week', o.paid_at AT TIME ZONE 'Africa/Lagos')::date AS wk
            FROM orders o
           WHERE o.shopper_id IS NOT NULL AND ${PAID}
             AND o.paid_at < ${w.endExclusive.toISOString()}::timestamptz
           GROUP BY 1, 2),
        first AS (SELECT shopper_id, min(wk) AS cohort FROM paid GROUP BY 1)
        SELECT f.cohort::text AS cohort, ((p.wk - f.cohort) / 7)::int AS since,
               count(*) AS shoppers
          FROM first f JOIN paid p ON p.shopper_id = f.shopper_id
         WHERE f.cohort >= ${firstWeek}::date
         GROUP BY 1, 2 ORDER BY 1, 2`,
  );
  const cohorts: { week: WatDate; shoppers: number; retained: number[] }[] = [];
  for (let week = firstWeek; week <= lastWeek; week = addWatDays(week, 7)) {
    const at = (since: number) =>
      num(cells.find((c) => c.cohort === week && c.since === since)?.shoppers ?? null);
    const later = Math.round((Date.parse(lastWeek) - Date.parse(week)) / (7 * 86_400_000));
    cohorts.push({
      week,
      shoppers: at(0),
      retained: Array.from({ length: later }, (_, i) => at(i + 1)),
    });
  }
  // Week 2 is the week after the first; only cohorts whose week 2 has ended count.
  const done = cohorts.filter((c) => addWatDays(c.week, 13) <= to && c.shoppers > 0);
  const base = done.reduce((n, c) => n + c.shoppers, 0);
  const back = done.reduce((n, c) => n + (c.retained[0] ?? 0), 0);
  return {
    ...active,
    week2_retention: rate(back, base),
    cohorts,
  };
}

/** Gap 92: check-ins and paid orders by network type (from the app's events) and browser. */
export async function conversion(tx: Tx, w: Window): Promise<Totals> {
  const by = async (column: SQL) =>
    (
      await rows<{ k: string; sessions: string; paid: string }>(
        tx,
        sql`SELECT coalesce(${column}, 'unknown') AS k, count(*) AS sessions,
                   count(*) FILTER (WHERE EXISTS (SELECT 1 FROM orders o
                     WHERE o.session_id = ss.id AND ${PAID})) AS paid
              FROM shopping_sessions ss
              JOIN devices d ON d.id = ss.device_id
              LEFT JOIN LATERAL (SELECT e.network_type FROM analytics.events e
                 WHERE e.session_id = ss.id AND e.network_type IS NOT NULL
                 ORDER BY e.occurred_at LIMIT 1) n ON true
             WHERE ${within(sql`ss.started_at`, w)}
             GROUP BY 1 ORDER BY 2 DESC, 1`,
      )
    ).map((r) => ({
      sessions: num(r.sessions),
      paid: num(r.paid),
      conversionRate: rate(num(r.paid), num(r.sessions)),
      key: r.k,
    }));
  return {
    byNetwork: (await by(sql`n.network_type`)).map(({ key, ...r }) => ({ network: key, ...r })),
    byBrowser: (await by(sql`d.browser`)).map(({ key, ...r }) => ({ browser: key, ...r })),
  };
}

/**
 * Gap 93: sales by the channel Paystack took the payment on, what refunds and chargebacks Skipa bore
 * (liability `skipa`, AD 8.4), and pilot stores' sales.
 */
export async function revenue(tx: Tx, w: Window): Promise<Totals> {
  const byChannel = await rows<{ channel: string; receipts: string; sales: string }>(
    tx,
    sql`SELECT coalesce(a.channel_paid, a.channel_requested) AS channel, count(*) AS receipts,
               sum(o.total_kobo) AS sales
          FROM orders o JOIN payment_attempts a ON a.order_id = o.id AND a.status = 'success'
         WHERE ${within(sql`o.paid_at`, w)} AND ${PAID}
         GROUP BY 1 ORDER BY 3 DESC, 1`,
  );
  const money = await numbers(
    tx,
    sql`SELECT
          (SELECT coalesce(sum(r.amount_kobo), 0) FROM refunds r
            WHERE r.liability = 'skipa' AND r.status = 'paid' AND ${within(sql`r.paid_at`, w)})
          + (SELECT coalesce(sum(d.amount_kobo), 0) FROM disputes d
            WHERE d.liability = 'skipa' AND d.status IN ('lost', 'accepted')
              AND ${within(sql`d.resolved_at`, w)}) AS skipa_cost_kobo,
          (SELECT coalesce(sum(o.total_kobo), 0) FROM orders o
             JOIN organisations og ON og.id = o.organisation_id
            WHERE og.plan = 'pilot' AND ${within(sql`o.paid_at`, w)} AND ${PAID}) AS pilot_sales_kobo`,
  );
  return {
    ...money,
    byChannel: byChannel.map((r) => ({
      channel: r.channel,
      receipts: num(r.receipts),
      salesKobo: num(r.sales),
    })),
  };
}

/** A numeric event property's 75th percentile (non-numbers ignored). */
function p75(event: string, property: string, w: Window): SQL {
  return sql`(SELECT round(percentile_cont(0.75) WITHIN GROUP (ORDER BY
                (e.properties ->> ${property})::numeric))
                FROM analytics.events e
               WHERE e.event_name = ${event} AND ${within(sql`e.occurred_at`, w)}
                 AND jsonb_typeof(e.properties -> ${property}) = 'number')`;
}

/**
 * Gap 94: p75 timings from the app's events (page load, scan, payment confirmation), shopper app
 * errors per 100 check-ins, and the share of POS postings that went through.
 */
export async function productHealth(tx: Tx, w: Window): Promise<Totals> {
  const figures = await numbers(
    tx,
    sql`SELECT ${p75('web_app_loaded', 'load_ms', w)} AS page_load_p75_ms,
               ${p75('product_scanned', 'scan_ms', w)} AS scan_p75_ms,
               ${p75('payment_succeeded', 'time_to_confirm_ms', w)} AS payment_confirm_p75_ms,
               (SELECT count(*) FROM error_events x
                 WHERE x.app = 'shopper' AND ${within(sql`x.occurred_at`, w)}) AS errors,
               (SELECT count(*) FROM shopping_sessions ss
                 WHERE ${within(sql`ss.started_at`, w)}) AS sessions,
               (SELECT count(*) FROM pos_postings p
                 WHERE p.status IN ('posted', 'exported', 'confirmed')
                   AND ${within(sql`p.created_at`, w)}) AS posted,
               (SELECT count(*) FROM pos_postings p
                 WHERE p.status IN ('posted', 'exported', 'confirmed', 'failed', 'dead')
                   AND ${within(sql`p.created_at`, w)}) AS attempted`,
  );
  const { errors, sessions, posted, attempted, ...timings } = figures;
  return {
    ...timings,
    errors_per_100_sessions: sessions ? Math.round(((errors ?? 0) / sessions) * 1_000) / 10 : null,
    pos_sync_success_rate: rate(posted ?? 0, attempted ?? 0),
  };
}

/**
 * Gap 94: each store side by side. Adoption needs the till's own transaction counts, which Skipa
 * doesn't have, so it is null (as on the stores list).
 */
export async function storeComparison(tx: Tx, w: Window): Promise<Totals> {
  const stores = await rows<{
    id: string;
    name: string;
    sales: string;
    sessions: string;
    paid: string;
    rating: string | null;
    checks: string;
    mismatches: string;
  }>(
    tx,
    sql`SELECT og.id, og.name,
               (SELECT coalesce(sum(o.total_kobo), 0) FROM orders o WHERE o.organisation_id = og.id
                   AND ${within(sql`o.paid_at`, w)} AND ${PAID}) AS sales,
               (SELECT count(*) FROM shopping_sessions ss WHERE ss.organisation_id = og.id
                   AND ${within(sql`ss.started_at`, w)}) AS sessions,
               (SELECT count(*) FROM shopping_sessions ss WHERE ss.organisation_id = og.id
                   AND ${within(sql`ss.started_at`, w)}
                   AND EXISTS (SELECT 1 FROM orders o WHERE o.session_id = ss.id AND ${PAID})) AS paid,
               (SELECT round(avg(r.rating), 1) FROM receipts r WHERE r.organisation_id = og.id
                   AND r.rating IS NOT NULL AND ${within(sql`r.rated_at`, w)}) AS rating,
               (SELECT count(*) FROM exit_checks c WHERE c.organisation_id = og.id
                   AND ${within(sql`c.completed_at`, w)}) AS checks,
               (SELECT count(*) FROM exit_checks c WHERE c.organisation_id = og.id
                   AND c.result = 'mismatch' AND ${within(sql`c.completed_at`, w)}) AS mismatches
          FROM organisations og WHERE og.status = 'live' ORDER BY og.name`,
  );
  return {
    stores: stores
      .map((r) => ({
        organisationId: r.id,
        name: r.name,
        salesKobo: num(r.sales),
        sessions: num(r.sessions),
        adoptionPct: null,
        conversionRate: rate(num(r.paid), num(r.sessions)),
        averageRating: orNull(r.rating),
        mismatchRate: rate(num(r.mismatches), num(r.checks)),
      }))
      .sort((a, b) => b.salesKobo - a.salesKobo || a.name.localeCompare(b.name)),
  };
}

/**
 * Gap 95 (with the loss categories the service adds): checker signals raised in the period, and
 * exit checks by store with the median time from paying to walking out.
 */
export async function loss(tx: Tx, w: Window): Promise<Totals> {
  const alerts = await rows<{
    checker_id: string;
    checker_name: string;
    organisation_id: string;
    store_name: string;
    branch_name: string;
    signal: string;
    raised_at: string;
  }>(
    tx,
    sql`SELECT s.user_id AS checker_id, u.name AS checker_name, s.organisation_id,
               og.name AS store_name, b.name AS branch_name, s.signal,
               to_char(s.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS raised_at
          FROM checker_signals s JOIN users u ON u.id = s.user_id
          JOIN organisations og ON og.id = s.organisation_id JOIN branches b ON b.id = s.branch_id
         WHERE ${within(sql`s.created_at`, w)}
         ORDER BY s.created_at DESC LIMIT 50`,
  );
  const byStore = await rows<{
    id: string;
    name: string;
    checks: string;
    flagged: string;
    random: string;
    mismatches: string;
    median: string | null;
  }>(
    tx,
    sql`SELECT og.id, og.name, count(c.id) AS checks,
               count(c.id) FILTER (WHERE c.decision = 'flagged') AS flagged,
               count(c.id) FILTER (WHERE c.random_check) AS random,
               count(c.id) FILTER (WHERE c.result = 'mismatch') AS mismatches,
               (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY
                   extract(epoch FROM o.exited_at - o.paid_at))::numeric)
                  FROM orders o WHERE o.organisation_id = og.id AND o.exited_at IS NOT NULL
                   AND ${within(sql`o.exited_at`, w)}) AS median
          FROM exit_checks c JOIN organisations og ON og.id = c.organisation_id
         WHERE ${within(sql`c.completed_at`, w)}
         GROUP BY 1, 2 ORDER BY 2`,
  );
  return {
    checkerAlerts: alerts.map((r) => ({
      checkerId: r.checker_id,
      checkerName: r.checker_name,
      organisationId: r.organisation_id,
      storeName: r.store_name,
      branchName: r.branch_name,
      signal: r.signal,
      raisedAt: r.raised_at,
    })),
    byStore: byStore.map((r) => ({
      organisationId: r.id,
      name: r.name,
      checks: num(r.checks),
      flagged: num(r.flagged),
      randomRate: rate(num(r.random), num(r.checks)),
      mismatchRate: rate(num(r.mismatches), num(r.checks)),
      medianSecondsToExit: orNull(r.median),
    })),
  };
}

/** Store breakdowns by report. */
export const STORE_EXTRAS = {
  traffic,
  funnel,
  sales,
  products,
  exit_loss: exitLoss,
  payments,
  shoppers,
  support,
} as const;

/** Platform breakdowns by report (engagement and Skipa home have none). */
export const PLATFORM_EXTRAS: Partial<Record<string, (tx: Tx, w: Window) => Promise<Totals>>> = {
  growth,
  conversion,
  revenue,
  product_health: productHealth,
  store_comparison: storeComparison,
  loss,
};
