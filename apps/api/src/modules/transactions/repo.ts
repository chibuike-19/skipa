// Transactions (11.1, 11.3, SA-06, SD-02, SD-05, CS-01, ST-09, SH-30): this module owns no tables. It
// reads receipts, orders, attempts, history, exit plans, POS postings, payout reports and the star
// ledger to list and trace what was sold, joining what other modules already show.
import { sql } from 'drizzle-orm';

import type { Tx } from '../../platform/db.ts';

const PAID = sql`o.status NOT IN ('created', 'pending', 'failed')`;
const uuids = (ids: readonly string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;

export interface ReceiptFilter {
  organisationId: string | null;
  branchIds: readonly string[] | null;
  q: string | null;
  /** From `q` (gap 40): exactly 4 digits also match the end of the shopper's masked number. */
  phoneLast4: string | null;
  /** From `q` (gap 40): a naira amount ("8950", "₦8,950", "8950.50") also matches the total. */
  qAmountKobo: number | null;
  status: string | null;
  channel: string | null;
  minKobo: number | null;
  maxKobo: number | null;
  from: Date | null;
  to: Date | null;
  before: { issuedAt: Date; id: string } | null;
  limit: number;
}

const RECEIPTS_FROM = sql`
      FROM receipts r
      JOIN orders o ON o.id = r.order_id
      JOIN branches b ON b.id = r.branch_id
      JOIN organisations og ON og.id = r.organisation_id
      LEFT JOIN LATERAL (
        SELECT coalesce(channel_paid, channel_requested) AS channel, reference
          FROM payment_attempts WHERE order_id = o.id AND status = 'success' LIMIT 1) a ON true
      LEFT JOIN exit_plans p ON p.order_id = o.id`;

/** The list's filters, without the cursor (totals use them too). */
function receiptsWhere(f: ReceiptFilter) {
  const like = f.q === null ? null : `${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return sql`(${f.organisationId}::uuid IS NULL OR r.organisation_id = ${f.organisationId}::uuid)
       AND (${f.branchIds === null} OR r.branch_id = ANY(${uuids(f.branchIds ?? [])}))
       AND (${like}::text IS NULL OR r.receipt_number ILIKE ${like} OR o.order_number ILIKE ${like}
            OR a.reference ILIKE ${like}
            OR (${f.qAmountKobo}::bigint IS NOT NULL AND o.total_kobo = ${f.qAmountKobo}::bigint)
            OR (${f.phoneLast4}::text IS NOT NULL AND EXISTS (
                  SELECT 1 FROM pii.shoppers s
                   WHERE s.id = o.shopper_id
                     AND right(regexp_replace(s.phone_masked, '[^0-9]', '', 'g'), 4) = ${f.phoneLast4})))
       AND (${f.status}::text IS NULL OR o.status = ${f.status})
       AND (${f.channel}::text IS NULL OR a.channel = ${f.channel})
       AND (${f.minKobo}::bigint IS NULL OR o.total_kobo >= ${f.minKobo}::bigint)
       AND (${f.maxKobo}::bigint IS NULL OR o.total_kobo <= ${f.maxKobo}::bigint)
       AND (${f.from?.toISOString() ?? null}::timestamptz IS NULL
            OR r.issued_at >= ${f.from?.toISOString() ?? null}::timestamptz)
       AND (${f.to?.toISOString() ?? null}::timestamptz IS NULL
            OR r.issued_at < ${f.to?.toISOString() ?? null}::timestamptz)`;
}

/** Receipts newest first, by store, branch, text (receipt, order or payment ref), status and more. */
export async function receipts(tx: Tx, f: ReceiptFilter) {
  const result = await tx.execute<{
    id: string;
    order_id: string;
    shopper_id: string | null;
    receipt_number: string;
    store_name: string;
    branch_name: string;
    issued_at: Date | string;
    total_kobo: string;
    status: string;
    item_count: number;
    channel: string | null;
    flagged: boolean | null;
    exit_result: string | null;
    pos_status: string | null;
    pos_attempts: number | null;
    charged_twice: boolean;
  }>(sql`
    SELECT r.id, o.id AS order_id, o.shopper_id, r.receipt_number, og.name AS store_name,
           b.name AS branch_name, r.issued_at, o.total_kobo, o.status, o.item_count,
           a.channel AS channel, p.flagged,
           (SELECT e.result FROM exit_checks e
             WHERE e.order_id = o.id AND e.result IS NOT NULL
             ORDER BY e.started_at DESC LIMIT 1) AS exit_result,
           pp.status AS pos_status, pp.attempts AS pos_attempts,
           EXISTS (SELECT 1 FROM stray_charges sc WHERE sc.order_id = o.id) AS charged_twice
      ${RECEIPTS_FROM}
      LEFT JOIN pos_postings pp ON pp.idempotency_key = 'sale:' || o.id::text
     WHERE ${receiptsWhere(f)}
       AND (${f.before === null}
            OR (r.issued_at, r.id) < (${f.before?.issuedAt.toISOString() ?? null}::timestamptz,
                                      ${f.before?.id ?? null}::uuid))
     ORDER BY r.issued_at DESC, r.id DESC
     LIMIT ${f.limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    shopperId: r.shopper_id,
    receiptNumber: r.receipt_number,
    storeName: r.store_name,
    branchName: r.branch_name,
    issuedAt: new Date(r.issued_at),
    totalKobo: Number(r.total_kobo),
    status: r.status,
    itemCount: r.item_count,
    channel: r.channel,
    flagged: r.flagged ?? false,
    exitResult: r.exit_result,
    posStatus: r.pos_status,
    posAttempts: r.pos_attempts ?? 0,
    chargedTwice: r.charged_twice,
  }));
}

/** Count and value of every receipt the filters match (the list's first page, gap 41). */
export async function receiptTotals(tx: Tx, f: ReceiptFilter) {
  const result = await tx.execute<{ n: number; total: string }>(sql`
    SELECT count(*)::int AS n, coalesce(sum(o.total_kobo), 0) AS total
      ${RECEIPTS_FROM}
     WHERE ${receiptsWhere(f)}`);
  return { count: result.rows[0]?.n ?? 0, totalKobo: Number(result.rows[0]?.total ?? 0) };
}

/** Who a receipt belongs to (for scoping a store's trace). */
export async function receiptScope(tx: Tx, receiptId: string) {
  const result = await tx.execute<{ order_id: string; organisation_id: string; branch_id: string }>(
    sql`SELECT order_id, organisation_id, branch_id FROM receipts WHERE id = ${receiptId}`,
  );
  const r = result.rows[0];
  return r
    ? { orderId: r.order_id, organisationId: r.organisation_id, branchId: r.branch_id }
    : undefined;
}

export async function receiptOfOrder(tx: Tx, orderId: string) {
  const result = await tx.execute<{ id: string }>(
    sql`SELECT id FROM receipts WHERE order_id = ${orderId}`,
  );
  return result.rows[0]?.id;
}

/** CS-01: every state change of the order with who made it. */
export async function history(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    created_at: Date | string;
    from_status: string | null;
    to_status: string;
    actor_type: string;
    actor_name: string | null;
    reason: string | null;
    request_id: string | null;
  }>(sql`
    SELECT h.created_at, h.from_status, h.to_status, h.actor_type, u.name AS actor_name, h.reason,
           h.request_id
      FROM order_status_history h LEFT JOIN users u ON u.id = h.actor_id
     WHERE h.order_id = ${orderId}
     ORDER BY h.created_at, h.id`);
  return result.rows.map((r) => ({
    at: new Date(r.created_at),
    toStatus: r.to_status,
    actor: r.actor_name ?? r.actor_type,
    reason: r.reason,
    requestId: r.request_id,
  }));
}

export async function paidAttempt(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    reference: string;
    channel: string;
    amount_kobo: string;
    paystack_fees_kobo: string | null;
    transaction_charge_kobo: string;
    card_bin: string | null;
    card_last4: string | null;
  }>(sql`
    SELECT reference, coalesce(channel_paid, channel_requested) AS channel, amount_kobo,
           paystack_fees_kobo, transaction_charge_kobo, card_bin, card_last4
      FROM payment_attempts
     WHERE order_id = ${orderId}
     ORDER BY (status = 'success') DESC, created_at DESC LIMIT 1`);
  const r = result.rows[0];
  return r
    ? {
        reference: r.reference,
        channel: r.channel,
        amountKobo: Number(r.amount_kobo),
        paystackFeesKobo: r.paystack_fees_kobo === null ? null : Number(r.paystack_fees_kobo),
        skipaFeeKobo: Number(r.transaction_charge_kobo),
        cardBin: r.card_bin,
        cardLast4: r.card_last4,
      }
    : undefined;
}

export async function salePosting(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    status: string;
    pos_reference: string | null;
    posted_at: Date | string | null;
  }>(sql`SELECT status, pos_reference, posted_at FROM pos_postings
          WHERE idempotency_key = ${`sale:${orderId}`}`);
  const r = result.rows[0];
  return {
    status: r?.status ?? 'none',
    posReference: r?.pos_reference ?? null,
    postedAt: r?.posted_at ? new Date(r.posted_at).toISOString() : null,
  };
}

/** The payout report for the WAT day the order was paid, once one exists. */
export async function payoutOf(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    date: string;
    payout_kobo: string;
    batch_kobo: string | null;
    settled_on: string | null;
  }>(sql`
    SELECT p.business_date::text AS date, p.payout_kobo, s.total_amount_kobo AS batch_kobo,
           s.settlement_date::text AS settled_on
      FROM orders o JOIN payout_reports p ON p.organisation_id = o.organisation_id
       AND p.business_date = (o.paid_at AT TIME ZONE 'Africa/Lagos')::date
      LEFT JOIN paystack_settlements s ON s.id = p.settlement_id
     WHERE o.id = ${orderId}`);
  const r = result.rows[0];
  return r
    ? {
        date: r.date,
        payoutKobo: Number(r.payout_kobo),
        // The Paystack payout this day's sales went out in (gap 83); null until settled.
        batchKobo: r.batch_kobo === null ? null : Number(r.batch_kobo),
        settledOn: r.settled_on,
      }
    : null;
}

/** ST-09: the store's registered shoppers by visits, with the stars they hold there. */
export async function storeShoppers(
  tx: Tx,
  f: {
    organisationId: string;
    branchIds: readonly string[] | null;
    minStars: number | null;
    maxStars: number | null;
    offset: number;
    limit: number;
  },
) {
  const result = await tx.execute<{
    shopper_id: string;
    visits: number;
    stars: number;
    last_visit_at: Date | string;
  }>(sql`
    WITH visits AS (
      SELECT o.shopper_id, count(*)::int AS visits, max(o.paid_at) AS last_visit_at
        FROM orders o
       WHERE o.organisation_id = ${f.organisationId} AND o.shopper_id IS NOT NULL AND ${PAID}
         AND (${f.branchIds === null} OR o.branch_id = ANY(${uuids(f.branchIds ?? [])}))
       GROUP BY o.shopper_id),
    stars AS (
      SELECT shopper_id, sum(delta)::int AS stars FROM star_ledger
       WHERE organisation_id = ${f.organisationId} GROUP BY shopper_id)
    SELECT v.shopper_id, v.visits, coalesce(s.stars, 0) AS stars, v.last_visit_at
      FROM visits v LEFT JOIN stars s ON s.shopper_id = v.shopper_id
     WHERE (${f.minStars}::int IS NULL OR coalesce(s.stars, 0) >= ${f.minStars}::int)
       AND (${f.maxStars}::int IS NULL OR coalesce(s.stars, 0) <= ${f.maxStars}::int)
     ORDER BY v.visits DESC, v.last_visit_at DESC, v.shopper_id
     OFFSET ${f.offset} LIMIT ${f.limit}`);
  return result.rows.map((r) => ({
    shopperId: r.shopper_id,
    visits: r.visits,
    stars: r.stars,
    lastVisitAt: new Date(r.last_visit_at),
  }));
}

/** SH-30: the stores a shopper paid at, most recent first. */
export async function visitedStores(tx: Tx, shopperId: string) {
  const result = await tx.execute<{
    organisation_id: string;
    store_name: string;
    last_visit_at: Date | string;
    last_branch_id: string;
  }>(sql`
    SELECT DISTINCT ON (o.organisation_id) o.organisation_id, og.name AS store_name,
           o.paid_at AS last_visit_at, o.branch_id AS last_branch_id
      FROM orders o JOIN organisations og ON og.id = o.organisation_id
     WHERE o.shopper_id = ${shopperId} AND ${PAID}
     ORDER BY o.organisation_id, o.paid_at DESC`);
  return result.rows
    .map((r) => ({
      organisationId: r.organisation_id,
      storeName: r.store_name,
      lastVisitAt: new Date(r.last_visit_at),
      lastBranchId: r.last_branch_id,
    }))
    .sort((a, b) => b.lastVisitAt.getTime() - a.lastVisitAt.getTime());
}

/** Star ranges on the store's Shoppers page; each `range` is a valid `starRange` filter. */
export const STAR_RANGES = [
  { range: '0-4', min: 0, max: 4 },
  { range: '5-9', min: 5, max: 9 },
  { range: '10-19', min: 10, max: 19 },
  { range: '20+', min: 20, max: null },
] as const;

/** ST-09 page figures over the same shoppers as the list (the store's, or some branches'). */
export async function storeShopperFigures(
  tx: Tx,
  f: { organisationId: string; branchIds: readonly string[] | null; now: Date; monthStart: string },
) {
  const now = f.now.toISOString();
  const result = await tx.execute<{
    shoppers: number;
    new_this_week: number;
    active_30d: number;
    repeat_30d: number;
    active_90d: number;
    visits_90d: number;
    stars_month: number;
    r0: number;
    r1: number;
    r2: number;
    r3: number;
  }>(sql`
    WITH paid AS (
      SELECT o.shopper_id, o.paid_at FROM orders o
       WHERE o.organisation_id = ${f.organisationId} AND o.shopper_id IS NOT NULL AND ${PAID}
         AND (${f.branchIds === null} OR o.branch_id = ANY(${uuids(f.branchIds ?? [])}))),
    per AS (
      SELECT shopper_id, min(paid_at) AS first_at,
             count(*) FILTER (WHERE paid_at >= ${now}::timestamptz - interval '30 days') AS v30,
             count(*) FILTER (WHERE paid_at >= ${now}::timestamptz - interval '90 days') AS v90
        FROM paid GROUP BY shopper_id),
    stars AS (
      SELECT shopper_id, sum(delta)::int AS stars FROM star_ledger
       WHERE organisation_id = ${f.organisationId} GROUP BY shopper_id),
    ranked AS (
      SELECT p.*, coalesce(s.stars, 0) AS stars FROM per p LEFT JOIN stars s USING (shopper_id))
    SELECT count(*)::int AS shoppers,
           count(*) FILTER (WHERE first_at >= ${now}::timestamptz - interval '7 days')::int AS new_this_week,
           count(*) FILTER (WHERE v30 > 0)::int AS active_30d,
           count(*) FILTER (WHERE v30 > 1)::int AS repeat_30d,
           count(*) FILTER (WHERE v90 > 0)::int AS active_90d,
           coalesce(sum(v90), 0)::int AS visits_90d,
           (SELECT coalesce(sum(l.delta), 0)::int FROM star_ledger l
              LEFT JOIN orders o ON o.id = l.order_id
             WHERE l.organisation_id = ${f.organisationId} AND l.delta > 0
               AND l.award_date_wat >= ${f.monthStart}::date
               AND (${f.branchIds === null} OR o.branch_id = ANY(${uuids(f.branchIds ?? [])})))
             AS stars_month,
           count(*) FILTER (WHERE stars <= 4)::int AS r0,
           count(*) FILTER (WHERE stars BETWEEN 5 AND 9)::int AS r1,
           count(*) FILTER (WHERE stars BETWEEN 10 AND 19)::int AS r2,
           count(*) FILTER (WHERE stars >= 20)::int AS r3
      FROM ranked`);
  const r = result.rows[0];
  const counts = [r?.r0 ?? 0, r?.r1 ?? 0, r?.r2 ?? 0, r?.r3 ?? 0];
  return {
    shoppers: r?.shoppers ?? 0,
    newThisWeek: r?.new_this_week ?? 0,
    active30d: r?.active_30d ?? 0,
    repeat30d: r?.repeat_30d ?? 0,
    active90d: r?.active_90d ?? 0,
    visits90d: r?.visits_90d ?? 0,
    starsIssuedThisMonth: r?.stars_month ?? 0,
    byStars: STAR_RANGES.map((s, i) => ({ range: s.range, shoppers: counts[i] ?? 0 })),
  };
}

/** Where the sale started (gap 83): the check-in, its branch and device, and the cart's length. */
export async function checkInOf(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    at: Date | string;
    branch_name: string;
    entry_point: string;
    platform: string;
    browser: string | null;
    app_version: string;
    cart_minutes: string;
    item_count: number;
  }>(sql`
    SELECT ss.started_at AS at, b.name AS branch_name, ss.entry_point, d.platform, d.browser,
           d.app_version,
           round(extract(epoch FROM o.created_at - ss.started_at) / 60) AS cart_minutes,
           o.item_count
      FROM orders o
      JOIN shopping_sessions ss ON ss.id = o.session_id
      JOIN branches b ON b.id = ss.branch_id
      JOIN devices d ON d.id = ss.device_id
     WHERE o.id = ${orderId}`);
  const r = result.rows[0];
  return r
    ? {
        checkIn: {
          at: new Date(r.at).toISOString(),
          branchName: r.branch_name,
          entryPoint: r.entry_point,
          device: [r.platform, r.browser].filter(Boolean).join(' · '),
          appVersion: r.app_version,
        },
        cart: { items: r.item_count, minutes: Math.max(0, Number(r.cart_minutes)) },
      }
    : { checkIn: null, cart: null };
}
