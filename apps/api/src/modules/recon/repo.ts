// Only this file touches the reconciliation tables: paystack_settlements, settlement_lines,
// reconciliation_runs, reconciliation_items and payout_reports. To match, it also reads (never
// writes) orders, payment_attempts, receipts, pos_postings, refunds, disputes, stray_charges,
// financial_adjustments and organisations: reconciliation is by nature a read across modules.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  billingStatements,
  paystackSettlements,
  payoutReports,
  reconciliationItems,
  reconciliationRuns,
  settlementLines,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

type Range = { start: Date; endExclusive: Date };
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

// ---- settlements --------------------------------------------------------------------------------

/** Organisations Paystack pays out to (an active subaccount). */
export async function subaccounts(tx: Tx) {
  const result = await tx.execute<{ id: string; code: string }>(sql`
    SELECT id, paystack_subaccount_code AS code FROM organisations
     WHERE paystack_subaccount_code IS NOT NULL AND paystack_subaccount_status = 'active'
     ORDER BY id`);
  return result.rows.map((r) => ({ organisationId: r.id, subaccountCode: r.code }));
}

/** Store or refresh a settlement; `changed` when it is new or its status moved. */
export async function upsertSettlement(
  tx: Tx,
  s: {
    organisationId: string;
    paystackSettlementId: number;
    subaccountCode: string;
    settlementDate: string;
    totalAmountKobo: number;
    totalFeesKobo: number;
    status: string;
    raw: unknown;
    now: Date;
  },
) {
  const [existing] = await tx
    .select({ id: paystackSettlements.id, status: paystackSettlements.status })
    .from(paystackSettlements)
    .where(eq(paystackSettlements.paystackSettlementId, s.paystackSettlementId))
    .for('update');
  if (existing) {
    await tx
      .update(paystackSettlements)
      .set({
        status: s.status,
        totalAmountKobo: s.totalAmountKobo,
        totalFeesKobo: s.totalFeesKobo,
        raw: s.raw,
        fetchedAt: s.now,
      })
      .where(eq(paystackSettlements.id, existing.id));
    return { id: existing.id, changed: existing.status !== s.status };
  }
  const [row] = await tx
    .insert(paystackSettlements)
    .values({
      organisationId: s.organisationId,
      paystackSettlementId: s.paystackSettlementId,
      subaccountCode: s.subaccountCode,
      settlementDate: s.settlementDate,
      totalAmountKobo: s.totalAmountKobo,
      totalFeesKobo: s.totalFeesKobo,
      status: s.status,
      raw: s.raw,
      fetchedAt: s.now,
    })
    .returning({ id: paystackSettlements.id });
  if (!row) throw new Error('settlement insert returned no row');
  return { id: row.id, changed: true };
}

export async function insertLines(
  tx: Tx,
  settlementId: string,
  organisationId: string,
  lines: {
    reference: string;
    amountKobo: number;
    paystackFeeKobo: number;
    skipaShareKobo: number;
    subaccountShareKobo: number;
  }[],
) {
  if (lines.length === 0) return;
  await tx
    .insert(settlementLines)
    .values(lines.map((l) => ({ settlementId, organisationId, ...l })))
    .onConflictDoNothing();
}

/** The WAT business dates of the orders these references paid for, and the settlement's own. */
export async function datesForSettlement(tx: Tx, settlementId: string) {
  const result = await tx.execute<{ date: string }>(sql`
    SELECT DISTINCT (o.paid_at AT TIME ZONE 'Africa/Lagos')::date::text AS date
      FROM settlement_lines l
      JOIN payment_attempts a ON a.reference = l.reference
      JOIN orders o ON o.id = a.order_id
     WHERE l.settlement_id = ${settlementId} AND o.paid_at IS NOT NULL
    UNION
    SELECT settlement_date::text FROM paystack_settlements WHERE id = ${settlementId}`);
  return result.rows.map((r) => r.date).sort();
}

// ---- what to match --------------------------------------------------------------------------------

export interface OrderRow {
  id: string;
  branchId: string;
  totalKobo: number;
  platformFeeKobo: number;
  receiptNumber: string | null;
  reference: string | null;
  attemptFeesKobo: number | null;
  postingStatus: string | null;
  postingTotalKobo: number | null;
  settlementId: string | null;
  lineAmountKobo: number | null;
  lineFeeKobo: number | null;
  lineSkipaShareKobo: number | null;
}

/** Orders paid on the day, with their receipt, POS sale and settlement line. */
export async function ordersForDay(
  tx: Tx,
  organisationId: string,
  day: Range,
): Promise<OrderRow[]> {
  const result = await tx.execute<{
    id: string;
    branch_id: string;
    total_kobo: string;
    platform_fee_kobo: string;
    receipt_number: string | null;
    reference: string | null;
    attempt_fees: string | null;
    posting_status: string | null;
    posting_total: string | null;
    settlement_id: string | null;
    line_amount: string | null;
    line_fee: string | null;
    line_skipa: string | null;
  }>(sql`
    SELECT o.id, o.branch_id, o.total_kobo, o.platform_fee_kobo, r.receipt_number,
           a.reference, a.paystack_fees_kobo AS attempt_fees,
           p.status AS posting_status, (p.payload->>'totalKobo') AS posting_total,
           l.settlement_id, l.amount_kobo AS line_amount, l.paystack_fee_kobo AS line_fee,
           l.skipa_share_kobo AS line_skipa
      FROM orders o
      LEFT JOIN receipts r ON r.order_id = o.id
      LEFT JOIN payment_attempts a ON a.order_id = o.id AND a.status = 'success'
      LEFT JOIN pos_postings p ON p.idempotency_key = 'sale:' || o.id::text
      LEFT JOIN LATERAL (
        SELECT sl.* FROM settlement_lines sl
          JOIN paystack_settlements ps ON ps.id = sl.settlement_id
         WHERE sl.reference = a.reference AND ps.status <> 'failed'
         ORDER BY ps.settlement_date DESC LIMIT 1) l ON true
     WHERE o.organisation_id = ${organisationId}
       AND o.paid_at >= ${ts(day.start)} AND o.paid_at < ${ts(day.endExclusive)}
       AND o.status NOT IN ('created', 'pending', 'failed')
     ORDER BY o.paid_at, o.id`);
  const n = (v: string | null) => (v === null ? null : Number(v));
  return result.rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    totalKobo: Number(r.total_kobo),
    platformFeeKobo: Number(r.platform_fee_kobo),
    receiptNumber: r.receipt_number,
    reference: r.reference,
    attemptFeesKobo: n(r.attempt_fees),
    postingStatus: r.posting_status,
    postingTotalKobo: n(r.posting_total),
    settlementId: r.settlement_id,
    lineAmountKobo: n(r.line_amount),
    lineFeeKobo: n(r.line_fee),
    lineSkipaShareKobo: n(r.line_skipa),
  }));
}

/** Refunds approved on the day and still not recorded as paid (AD §6.8). */
export async function unrecordedRefunds(tx: Tx, organisationId: string, day: Range) {
  const result = await tx.execute<{
    id: string;
    branch_id: string;
    amount_kobo: string;
    approved_at: Date | string;
  }>(sql`
    SELECT id, branch_id, amount_kobo, approved_at FROM refunds
     WHERE organisation_id = ${organisationId} AND status = 'approved'
       AND approved_at >= ${ts(day.start)} AND approved_at < ${ts(day.endExclusive)}`);
  return result.rows.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    amountKobo: Number(r.amount_kobo),
    approvedAt: new Date(r.approved_at),
  }));
}

/**
 * Refunds recorded as paid and chargebacks lost on the day, with their POS posting: each must
 * reach the POS like a sale (PO-04, PY-10).
 */
export async function givenBack(tx: Tx, organisationId: string, day: Range) {
  const result = await tx.execute<{
    subject_type: 'refund' | 'dispute';
    id: string;
    branch_id: string;
    amount_kobo: string;
    posting_status: string | null;
  }>(sql`
    SELECT 'refund' AS subject_type, f.id, f.branch_id, f.amount_kobo, p.status AS posting_status
      FROM refunds f
      LEFT JOIN pos_postings p ON p.idempotency_key = 'refund:' || f.id::text
     WHERE f.organisation_id = ${organisationId} AND f.status = 'paid'
       AND f.recorded_at >= ${ts(day.start)} AND f.recorded_at < ${ts(day.endExclusive)}
    UNION ALL
    SELECT 'dispute', d.id, o.branch_id, d.amount_kobo, p.status
      FROM disputes d JOIN orders o ON o.id = d.order_id
      LEFT JOIN pos_postings p ON p.idempotency_key = 'chargeback:' || d.id::text
     WHERE d.organisation_id = ${organisationId} AND d.status = 'lost'
       AND d.resolved_at >= ${ts(day.start)} AND d.resolved_at < ${ts(day.endExclusive)}`);
  return result.rows.map((r) => ({
    subjectType: r.subject_type,
    id: r.id,
    branchId: r.branch_id,
    amountKobo: Number(r.amount_kobo),
    postingStatus: r.posting_status,
  }));
}

/** Money taken twice for one order, found on the day (IR-02). */
export async function duplicateCharges(tx: Tx, organisationId: string, day: Range) {
  const result = await tx.execute<{
    id: string;
    reference: string;
    amount_kobo: string;
    branch_id: string | null;
  }>(sql`
    SELECT s.id, s.reference, s.amount_kobo, o.branch_id FROM stray_charges s
      LEFT JOIN orders o ON o.id = s.order_id
     WHERE s.organisation_id = ${organisationId} AND s.cause = 'duplicate_charge'
       AND s.detected_at >= ${ts(day.start)} AND s.detected_at < ${ts(day.endExclusive)}`);
  return result.rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    amountKobo: Number(r.amount_kobo),
    branchId: r.branch_id,
  }));
}

/**
 * Lines that match no payment Skipa made, in the settlements that pay out this day's sales (the
 * earliest sales day among a settlement's lines; its own date when none match).
 */
export async function unknownLines(tx: Tx, organisationId: string, date: string) {
  const result = await tx.execute<{
    settlement_id: string;
    reference: string;
    amount_kobo: string;
  }>(
    sql`
    WITH s AS (
      SELECT ps.id, coalesce(
               (SELECT min((o.paid_at AT TIME ZONE 'Africa/Lagos')::date)
                  FROM settlement_lines l2
                  JOIN payment_attempts a ON a.reference = l2.reference
                  JOIN orders o ON o.id = a.order_id
                 WHERE l2.settlement_id = ps.id),
               ps.settlement_date) AS day
        FROM paystack_settlements ps
       WHERE ps.organisation_id = ${organisationId}
         AND ps.settlement_date BETWEEN ${date}::date AND ${date}::date + 14)
    SELECT l.settlement_id, l.reference, l.amount_kobo FROM settlement_lines l
      JOIN s ON s.id = l.settlement_id
     WHERE s.day = ${date}::date
       AND NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.reference = l.reference)
     ORDER BY l.reference`,
  );
  return result.rows.map((r) => ({
    settlementId: r.settlement_id,
    reference: r.reference,
    amountKobo: Number(r.amount_kobo),
  }));
}

/** Chargebacks charged to the store on the day (receivables, AD-09). */
export async function chargebacksForDay(tx: Tx, organisationId: string, day: Range) {
  const result = await tx.execute<{ total: string }>(sql`
    SELECT coalesce(sum(amount_kobo), 0) AS total FROM financial_adjustments
     WHERE organisation_id = ${organisationId} AND kind = 'chargeback_receivable'
       AND created_at >= ${ts(day.start)} AND created_at < ${ts(day.endExclusive)}`);
  return Number(result.rows[0]?.total ?? 0);
}

/** Refunds the store paid shoppers itself on the day (shown outside the payout, AD-07). */
export async function refundsPaidForDay(tx: Tx, organisationId: string, day: Range) {
  const result = await tx.execute<{ total: string }>(sql`
    SELECT coalesce(sum(amount_kobo), 0) AS total FROM refunds
     WHERE organisation_id = ${organisationId} AND status = 'paid'
       AND paid_at >= ${ts(day.start)} AND paid_at < ${ts(day.endExclusive)}`);
  return Number(result.rows[0]?.total ?? 0);
}

// ---- runs and items -------------------------------------------------------------------------------

export async function insertRun(
  tx: Tx,
  run: { organisationId: string; businessDate: string; trigger: string; now: Date },
) {
  const [row] = await tx
    .insert(reconciliationRuns)
    .values({
      organisationId: run.organisationId,
      businessDate: run.businessDate,
      trigger: run.trigger,
      status: 'running',
      startedAt: run.now,
    })
    .returning({ id: reconciliationRuns.id });
  if (!row) throw new Error('run insert returned no row');
  return row.id;
}

export async function finishRun(
  tx: Tx,
  id: string,
  counts: { ordersTotal: number; matched: number; unmatched: number; now: Date },
) {
  await tx
    .update(reconciliationRuns)
    .set({
      status: 'completed',
      ordersTotal: counts.ordersTotal,
      matched: counts.matched,
      unmatched: counts.unmatched,
      finishedAt: counts.now,
    })
    .where(eq(reconciliationRuns.id, id));
}

/** Items already raised for this organisation and business date, by any run. */
export async function itemsForDate(tx: Tx, organisationId: string, date: string) {
  const result = await tx.execute<{
    id: string;
    subject_type: string;
    subject_id: string;
    cause: string;
    status: string;
  }>(sql`
    SELECT i.id, i.subject_type, i.subject_id, i.cause, i.status
      FROM reconciliation_items i JOIN reconciliation_runs r ON r.id = i.run_id
     WHERE i.organisation_id = ${organisationId} AND r.business_date = ${date}::date
     FOR UPDATE OF i`);
  return result.rows.map((r) => ({
    id: r.id,
    key: `${r.subject_type}:${r.subject_id}:${r.cause}`,
    status: r.status,
  }));
}

export interface NewItem {
  branchId: string | null;
  subjectType: 'order' | 'refund' | 'dispute' | 'stray_charge' | 'settlement';
  subjectId: string;
  receiptOk: boolean;
  posOk: boolean;
  paystackOk: boolean;
  cause: string;
  detail: string;
}

export async function insertItems(
  tx: Tx,
  runId: string,
  organisationId: string,
  items: NewItem[],
  now: Date,
) {
  if (items.length === 0) return;
  await tx
    .insert(reconciliationItems)
    .values(items.map((i) => ({ ...i, runId, organisationId, status: 'open', createdAt: now })));
}

/** A re-run found these matched after all: closed, saying so. */
export async function closeMatched(tx: Tx, ids: string[], now: Date) {
  if (ids.length === 0) return;
  await tx
    .update(reconciliationItems)
    .set({ status: 'resolved', resolutionReason: 'Matched on a later run', resolvedAt: now })
    .where(inArray(reconciliationItems.id, ids));
}

export async function openItemCount(tx: Tx, organisationId: string, date: string) {
  const result = await tx.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM reconciliation_items i
      JOIN reconciliation_runs r ON r.id = i.run_id
     WHERE i.organisation_id = ${organisationId} AND r.business_date = ${date}::date
       AND i.status = 'open'`);
  return result.rows[0]?.n ?? 0;
}

// ---- payout reports -------------------------------------------------------------------------------

export async function upsertPayoutReport(
  tx: Tx,
  r: {
    organisationId: string;
    settlementId: string | null;
    businessDate: string;
    receiptsCount: number;
    salesKobo: number;
    paystackFeesKobo: number;
    skipaFeeKobo: number;
    chargebacksKobo: number;
    payoutKobo: number;
    refundsPaidByStoreKobo: number;
    status: 'tied' | 'mismatch' | 'awaiting_payout';
    now: Date;
  },
) {
  const { now, ...values } = r;
  await tx
    .insert(payoutReports)
    .values({ ...values, generatedAt: now })
    .onConflictDoUpdate({
      target: [payoutReports.organisationId, payoutReports.businessDate],
      set: { ...values, generatedAt: now },
    });
}

export async function payoutReport(tx: Tx, organisationId: string, date: string) {
  const result = await tx.execute<{
    business_date: string;
    receipts_count: number;
    sales_kobo: string;
    paystack_fees_kobo: string;
    skipa_fee_kobo: string;
    chargebacks_kobo: string;
    payout_kobo: string;
    refunds_paid_by_store_kobo: string;
    status: 'tied' | 'mismatch' | 'awaiting_payout';
    last4: string | null;
    bank_name: string | null;
    settlement_date: string | null;
  }>(sql`
    SELECT p.business_date::text, p.receipts_count, p.sales_kobo, p.paystack_fees_kobo,
           p.skipa_fee_kobo, p.chargebacks_kobo, p.payout_kobo, p.refunds_paid_by_store_kobo,
           p.status, o.settlement_account_last4 AS last4, o.settlement_bank_name AS bank_name,
           s.settlement_date::text AS settlement_date
      FROM payout_reports p JOIN organisations o ON o.id = p.organisation_id
      LEFT JOIN paystack_settlements s ON s.id = p.settlement_id
     WHERE p.organisation_id = ${organisationId} AND p.business_date = ${date}::date`);
  const r = result.rows[0];
  if (!r) return undefined;
  return {
    date: r.business_date,
    receipts: r.receipts_count,
    salesKobo: Number(r.sales_kobo),
    paystackFeesKobo: Number(r.paystack_fees_kobo),
    skipaFeeKobo: Number(r.skipa_fee_kobo),
    chargebacksKobo: Number(r.chargebacks_kobo),
    payoutKobo: Number(r.payout_kobo),
    refundsPaidByStoreKobo: Number(r.refunds_paid_by_store_kobo),
    status: r.status,
    bankLast4: r.last4,
    bankName: r.bank_name,
    // Paystack gives the day it paid out, not the time the bank credited it.
    paidOutOn: r.status === 'awaiting_payout' ? null : r.settlement_date,
  };
}

/** Dates to match again at 02:00: payouts still awaited or items still open, last 14 days. */
export async function datesToRecheck(tx: Tx, organisationId: string, since: string) {
  const result = await tx.execute<{ date: string }>(sql`
    SELECT business_date::text AS date FROM payout_reports
     WHERE organisation_id = ${organisationId} AND business_date >= ${since}::date
       AND status <> 'tied'
    UNION
    SELECT r.business_date::text FROM reconciliation_items i
      JOIN reconciliation_runs r ON r.id = i.run_id
     WHERE i.organisation_id = ${organisationId} AND r.business_date >= ${since}::date
       AND i.status = 'open'`);
  return result.rows.map((r) => r.date).sort();
}

/** Organisations with paid orders on the day, or a settlement dated that day. */
export async function organisationsWithActivity(tx: Tx, day: Range, date: string) {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT DISTINCT organisation_id AS id FROM orders
     WHERE paid_at >= ${ts(day.start)} AND paid_at < ${ts(day.endExclusive)}
    UNION
    SELECT organisation_id FROM paystack_settlements WHERE settlement_date = ${date}::date
    UNION
    SELECT organisation_id FROM payout_reports WHERE status <> 'tied'`);
  return result.rows.map((r) => r.id);
}

// ---- the store screens ----------------------------------------------------------------------------

/** Per WAT day in the range: receipts, sales, POS sales, items and the payout report. */
export async function days(
  tx: Tx,
  organisationId: string,
  range: Range,
  branchIds: readonly string[] | null,
) {
  const branchFilter = (column: string) =>
    branchIds === null
      ? sql`true`
      : sql`${sql.raw(column)} = ANY(${`{${branchIds.join(',')}}`}::uuid[])`;
  const result = await tx.execute<{
    date: string;
    receipts: number;
    sales: string;
    pos_sales: string;
    open_items: number;
    all_items: number;
    report_status: string | null;
    payout: string | null;
  }>(sql`
    WITH sold AS (
      SELECT (o.paid_at AT TIME ZONE 'Africa/Lagos')::date AS date, count(*)::int AS receipts,
             sum(o.total_kobo) AS sales,
             sum(CASE WHEN p.status IN ('posted', 'confirmed')
                      THEN (p.payload->>'totalKobo')::bigint ELSE 0 END) AS pos_sales
        FROM orders o
        LEFT JOIN pos_postings p ON p.idempotency_key = 'sale:' || o.id::text
       WHERE o.organisation_id = ${organisationId}
         AND o.paid_at >= ${ts(range.start)} AND o.paid_at < ${ts(range.endExclusive)}
         AND o.status NOT IN ('created', 'pending', 'failed')
         AND ${branchFilter('o.branch_id')}
       GROUP BY 1),
    items AS (
      SELECT r.business_date AS date,
             (count(*) FILTER (WHERE i.status = 'open'))::int AS open_items,
             count(*)::int AS all_items
        FROM reconciliation_items i JOIN reconciliation_runs r ON r.id = i.run_id
       WHERE i.organisation_id = ${organisationId}
         AND r.business_date >= (${ts(range.start)} AT TIME ZONE 'Africa/Lagos')::date
         AND r.business_date < (${ts(range.endExclusive)} AT TIME ZONE 'Africa/Lagos')::date
         AND (${branchIds === null} OR ${branchFilter('i.branch_id')})
       GROUP BY 1)
    SELECT s.date::text AS date, s.receipts, s.sales, s.pos_sales,
           coalesce(i.open_items, 0) AS open_items, coalesce(i.all_items, 0) AS all_items,
           p.status AS report_status, p.payout_kobo AS payout
      FROM sold s
      LEFT JOIN items i ON i.date = s.date
      LEFT JOIN payout_reports p ON p.organisation_id = ${organisationId} AND p.business_date = s.date
     ORDER BY s.date DESC`);
  return result.rows.map((r) => ({
    date: r.date,
    receipts: r.receipts,
    salesKobo: Number(r.sales),
    posSalesKobo: Number(r.pos_sales),
    openItems: r.open_items,
    allItems: r.all_items,
    reportStatus: r.report_status,
    payoutKobo: r.payout === null ? null : Number(r.payout),
  }));
}

export interface ItemRow {
  id: string;
  branchId: string | null;
  subjectType: string;
  subjectId: string;
  cause: string;
  detail: string;
  status: string;
  receiptOk: boolean;
  posOk: boolean;
  paystackOk: boolean;
  reference: string | null;
  amountKobo: number | null;
  liability: string | null;
  businessDate: string;
  branchName: string | null;
}

const itemSelect = sql`
  SELECT i.id, i.organisation_id, i.branch_id, i.subject_type, i.subject_id, i.cause, i.detail,
         i.status, i.receipt_ok, i.pos_ok, i.paystack_ok, r.business_date::text AS business_date,
         coalesce(rc.receipt_number, sc.reference) AS reference,
         coalesce(o.total_kobo, f.amount_kobo, d.amount_kobo, sc.amount_kobo) AS amount_kobo,
         coalesce(f.liability, d.liability) AS liability, b.name AS branch_name
    FROM reconciliation_items i
    JOIN reconciliation_runs r ON r.id = i.run_id
    LEFT JOIN branches b ON b.id = i.branch_id
    LEFT JOIN orders o ON i.subject_type = 'order' AND o.id = i.subject_id
    LEFT JOIN receipts rc ON i.subject_type = 'order' AND rc.order_id = i.subject_id
    LEFT JOIN refunds f ON i.subject_type = 'refund' AND f.id = i.subject_id
    LEFT JOIN disputes d ON i.subject_type = 'dispute' AND d.id = i.subject_id
    LEFT JOIN stray_charges sc ON i.subject_type = 'stray_charge' AND sc.id = i.subject_id`;

type RawItem = {
  id: string;
  branch_id: string | null;
  subject_type: string;
  subject_id: string;
  cause: string;
  detail: string;
  status: string;
  receipt_ok: boolean;
  pos_ok: boolean;
  paystack_ok: boolean;
  business_date: string;
  reference: string | null;
  amount_kobo: string | null;
  liability: string | null;
  branch_name: string | null;
};

const itemOut = (r: RawItem): ItemRow => ({
  id: r.id,
  branchId: r.branch_id,
  subjectType: r.subject_type,
  subjectId: r.subject_id,
  cause: r.cause,
  detail: r.detail,
  status: r.status,
  receiptOk: r.receipt_ok,
  posOk: r.pos_ok,
  paystackOk: r.paystack_ok,
  reference: r.reference,
  amountKobo: r.amount_kobo === null ? null : Number(r.amount_kobo),
  liability: r.liability,
  businessDate: r.business_date,
  branchName: r.branch_name,
});

export async function listItems(
  tx: Tx,
  organisationId: string,
  filter: {
    date: string | null;
    status: string | null;
    before: string | null;
    branchIds: readonly string[] | null;
    limit: number;
  },
) {
  const result = await tx.execute<RawItem>(sql`
    ${itemSelect}
     WHERE i.organisation_id = ${organisationId}
       AND (${filter.date}::date IS NULL OR r.business_date = ${filter.date}::date)
       AND (${filter.status}::text IS NULL OR i.status = ${filter.status})
       AND (${filter.before}::uuid IS NULL OR i.id < ${filter.before}::uuid)
       AND (${filter.branchIds === null}
            OR i.branch_id = ANY(${`{${(filter.branchIds ?? []).join(',')}}`}::uuid[]))
     ORDER BY i.id DESC
     LIMIT ${filter.limit}`);
  return result.rows.map(itemOut);
}

/** The super admin's list (gap 88): every store's items, with the store's name. */
export async function listAllItems(
  tx: Tx,
  filter: {
    organisationId: string | null;
    status: string | null;
    cause: string | null;
    before: string | null;
    limit: number;
  },
) {
  const result = await tx.execute<RawItem & { organisation_id: string; store_name: string }>(sql`
    SELECT x.*, og.name AS store_name FROM (
      ${itemSelect}
       WHERE (${filter.organisationId}::uuid IS NULL OR i.organisation_id = ${filter.organisationId}::uuid)
         AND (${filter.status}::text IS NULL OR i.status = ${filter.status})
         AND (${filter.cause}::text IS NULL OR i.cause = ${filter.cause})
         AND (${filter.before}::uuid IS NULL OR i.id < ${filter.before}::uuid)
       ORDER BY i.id DESC
       LIMIT ${filter.limit}) x
      JOIN organisations og ON og.id = x.organisation_id
     ORDER BY x.id DESC`);
  return result.rows.map((r) => ({
    ...itemOut(r),
    organisationId: r.organisation_id,
    storeName: r.store_name,
  }));
}

export async function item(tx: Tx, organisationId: string, id: string, lock = false) {
  const result = await tx.execute<RawItem>(sql`
    ${itemSelect}
     WHERE i.organisation_id = ${organisationId} AND i.id = ${id}
     ${lock ? sql`FOR UPDATE OF i` : sql``}`);
  const r = result.rows[0];
  return r ? itemOut(r) : undefined;
}

export async function resolveItem(
  tx: Tx,
  id: string,
  resolution: { reason: string; userId: string; now: Date },
) {
  await tx
    .update(reconciliationItems)
    .set({
      status: 'resolved',
      resolutionReason: resolution.reason,
      resolvedBy: resolution.userId,
      resolvedAt: resolution.now,
    })
    .where(and(eq(reconciliationItems.id, id), eq(reconciliationItems.status, 'open')));
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string;
    branchId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
    ipHash: Buffer | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ...row });
}

export async function latestRun(tx: Tx, organisationId: string, date: string) {
  const [row] = await tx
    .select({ id: reconciliationRuns.id, matched: reconciliationRuns.matched })
    .from(reconciliationRuns)
    .where(
      and(
        eq(reconciliationRuns.organisationId, organisationId),
        eq(reconciliationRuns.businessDate, date),
      ),
    )
    .orderBy(desc(reconciliationRuns.startedAt))
    .limit(1);
  return row;
}

// ---- monthly billing (SA-08) ----------------------------------------------------------------------

/**
 * Per organisation, the month's settled Skipa payments (by settlement date): sales, the fee the
 * orders carried, Skipa's share Paystack split, and the highest fee rate charged.
 */
export async function monthSettled(tx: Tx, month: string) {
  const result = await tx.execute<{
    organisation_id: string;
    transactions: number;
    sales: string;
    fee_expected: string;
    fee_split: string;
    fee_bps: number | null;
    payments_off: number;
  }>(sql`
    SELECT l.organisation_id, count(*)::int AS transactions, sum(l.amount_kobo) AS sales,
           (count(*) FILTER (WHERE abs(l.skipa_share_kobo - o.platform_fee_kobo) > 100))::int
             AS payments_off,
           sum(o.platform_fee_kobo) AS fee_expected, sum(l.skipa_share_kobo) AS fee_split,
           max(o.platform_fee_bps) AS fee_bps
      FROM settlement_lines l
      JOIN paystack_settlements s ON s.id = l.settlement_id
      JOIN payment_attempts a ON a.reference = l.reference
      JOIN orders o ON o.id = a.order_id
     WHERE s.status <> 'failed'
       AND s.settlement_date >= ${month}::date
       AND s.settlement_date < (${month}::date + interval '1 month')
     GROUP BY l.organisation_id`);
  return result.rows.map((r) => ({
    organisationId: r.organisation_id,
    transactions: r.transactions,
    settledSalesKobo: Number(r.sales),
    feeExpectedKobo: Number(r.fee_expected),
    feeSplitKobo: Number(r.fee_split),
    feeRateBps: r.fee_bps ?? 0,
    paymentsOff: r.payments_off,
  }));
}

export async function upsertBillingStatement(
  tx: Tx,
  s: {
    organisationId: string;
    month: string;
    settledSalesKobo: number;
    feeRateBps: number;
    feeExpectedKobo: number;
    feeSplitByPaystackKobo: number;
    status: 'matched' | 'mismatch' | 'pilot_no_fee';
    now: Date;
  },
) {
  const { now, ...values } = s;
  await tx
    .insert(billingStatements)
    .values({ ...values, generatedAt: now })
    .onConflictDoUpdate({
      target: [billingStatements.organisationId, billingStatements.month],
      set: { ...values, generatedAt: now },
    });
}

export async function billingStatementsFor(tx: Tx, month: string) {
  const result = await tx.execute<{
    organisation_id: string;
    store_name: string;
    month: string;
    settled_sales_kobo: string;
    fee_rate_bps: number;
    fee_expected_kobo: string;
    fee_split_by_paystack_kobo: string;
    status: 'matched' | 'mismatch' | 'pilot_no_fee';
  }>(sql`
    SELECT b.organisation_id, o.name AS store_name, b.month::text AS month, b.settled_sales_kobo,
           b.fee_rate_bps, b.fee_expected_kobo, b.fee_split_by_paystack_kobo, b.status
      FROM billing_statements b JOIN organisations o ON o.id = b.organisation_id
     WHERE b.month = ${month}::date
     ORDER BY (b.status = 'mismatch') DESC, o.name`);
  return result.rows.map((r) => ({
    organisationId: r.organisation_id,
    storeName: r.store_name,
    month: r.month,
    settledSalesKobo: Number(r.settled_sales_kobo),
    feeRateBps: r.fee_rate_bps,
    feeExpectedKobo: Number(r.fee_expected_kobo),
    feeSplitByPaystackKobo: Number(r.fee_split_by_paystack_kobo),
    status: r.status,
  }));
}

/** The super admin's day across stores (11.1, PO-07): one row per store with sales or a report. */
export async function platformDay(tx: Tx, date: string, day: Range) {
  const result = await tx.execute<{
    organisation_id: string;
    store_name: string;
    receipts: number;
    sales: string;
    pos_sales: string;
    open_items: number;
    all_items: number;
    report_status: string | null;
    payout: string | null;
  }>(sql`
    WITH sold AS (
      SELECT o.organisation_id, count(*)::int AS receipts, sum(o.total_kobo) AS sales,
             sum(CASE WHEN p.status IN ('posted', 'confirmed')
                      THEN (p.payload->>'totalKobo')::bigint ELSE 0 END) AS pos_sales
        FROM orders o
        LEFT JOIN pos_postings p ON p.idempotency_key = 'sale:' || o.id::text
       WHERE o.paid_at >= ${ts(day.start)} AND o.paid_at < ${ts(day.endExclusive)}
         AND o.status NOT IN ('created', 'pending', 'failed')
       GROUP BY 1),
    items AS (
      SELECT i.organisation_id, (count(*) FILTER (WHERE i.status = 'open'))::int AS open_items,
             count(*)::int AS all_items
        FROM reconciliation_items i JOIN reconciliation_runs r ON r.id = i.run_id
       WHERE r.business_date = ${date}::date
       GROUP BY 1),
    orgs AS (
      SELECT organisation_id FROM sold
      UNION SELECT organisation_id FROM payout_reports WHERE business_date = ${date}::date)
    SELECT g.organisation_id, og.name AS store_name, coalesce(s.receipts, 0) AS receipts,
           coalesce(s.sales, 0) AS sales, coalesce(s.pos_sales, 0) AS pos_sales,
           coalesce(i.open_items, 0) AS open_items, coalesce(i.all_items, 0) AS all_items,
           p.status AS report_status, p.payout_kobo AS payout
      FROM orgs g
      JOIN organisations og ON og.id = g.organisation_id
      LEFT JOIN sold s ON s.organisation_id = g.organisation_id
      LEFT JOIN items i ON i.organisation_id = g.organisation_id
      LEFT JOIN payout_reports p ON p.organisation_id = g.organisation_id
           AND p.business_date = ${date}::date
     ORDER BY coalesce(i.open_items, 0) DESC, og.name`);
  return result.rows.map((r) => ({
    organisationId: r.organisation_id,
    storeName: r.store_name,
    receipts: r.receipts,
    salesKobo: Number(r.sales),
    posSalesKobo: Number(r.pos_sales),
    openItems: r.open_items,
    allItems: r.all_items,
    reportStatus: r.report_status,
    payoutKobo: r.payout === null ? null : Number(r.payout),
  }));
}

/**
 * Store figures for the reconciliation page: paid orders since `since` and how many never had an
 * item (matched first time), open items now, and Skipa's fee on payout reports since `monthStart`.
 */
export async function summary(
  tx: Tx,
  organisationId: string,
  filter: { branchIds: readonly string[] | null; since: Date; monthStart: string },
) {
  const branches = filter.branchIds === null ? null : `{${filter.branchIds.join(',')}}`;
  const result = await tx.execute<{
    orders: number;
    with_items: number;
    open_items: number;
    fees: string | null;
  }>(sql`
    SELECT
      (SELECT count(*)::int FROM orders o
        WHERE o.organisation_id = ${organisationId}::uuid
          AND o.paid_at >= ${filter.since.toISOString()}::timestamptz
          AND o.status NOT IN ('created', 'pending', 'failed')
          AND (${branches}::uuid[] IS NULL OR o.branch_id = ANY(${branches}::uuid[]))) AS orders,
      (SELECT count(DISTINCT o.id)::int FROM orders o
         JOIN reconciliation_items i ON i.subject_type = 'order' AND i.subject_id = o.id
        WHERE o.organisation_id = ${organisationId}::uuid
          AND o.paid_at >= ${filter.since.toISOString()}::timestamptz
          AND o.status NOT IN ('created', 'pending', 'failed')
          AND (${branches}::uuid[] IS NULL OR o.branch_id = ANY(${branches}::uuid[]))) AS with_items,
      (SELECT count(*)::int FROM reconciliation_items i
        WHERE i.organisation_id = ${organisationId}::uuid AND i.status = 'open'
          AND (${branches}::uuid[] IS NULL OR i.branch_id = ANY(${branches}::uuid[]))) AS open_items,
      (SELECT sum(skipa_fee_kobo)::text FROM payout_reports
        WHERE organisation_id = ${organisationId}::uuid
          AND business_date >= ${filter.monthStart}::date) AS fees`);
  const r = result.rows[0];
  return {
    orders: r?.orders ?? 0,
    withItems: r?.with_items ?? 0,
    openItems: r?.open_items ?? 0,
    skipaFeesKobo: Number(r?.fees ?? 0),
  };
}
