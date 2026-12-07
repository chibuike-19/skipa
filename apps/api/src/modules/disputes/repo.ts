// Only this file touches disputes, chargeback_reserve_ledger and financial_adjustments.
// (Lists join orders and organisations for the order number, branch and store name: read only.)
import type { DisputeStatus } from '@skipa/domain/disputes';
import { and, desc, eq, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  chargebackReserveLedger,
  disputes,
  financialAdjustments,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

const disputeColumns = {
  id: disputes.id,
  organisationId: disputes.organisationId,
  orderId: disputes.orderId,
  paymentAttemptId: disputes.paymentAttemptId,
  paystackDisputeId: disputes.paystackDisputeId,
  category: disputes.category,
  amountKobo: disputes.amountKobo,
  status: sql<DisputeStatus>`${disputes.status}`,
  dueAt: disputes.dueAt,
  evidenceSubmittedAt: disputes.evidenceSubmittedAt,
  evidenceFiles: disputes.evidenceFiles,
  liability: sql<'store' | 'skipa'>`${disputes.liability}`,
  resolvedAt: disputes.resolvedAt,
  createdAt: disputes.createdAt,
};
export type DisputeRow = NonNullable<Awaited<ReturnType<typeof disputeById>>>;

export interface EvidenceFile {
  fileName: string;
  sha256: string;
  bytes: number;
  evidenceId: number;
  submittedAt: string;
}

export async function disputeById(tx: Tx, id: string) {
  const [row] = await tx.select(disputeColumns).from(disputes).where(eq(disputes.id, id));
  return row;
}

export async function lockDispute(tx: Tx, id: string) {
  const [row] = await tx
    .select(disputeColumns)
    .from(disputes)
    .where(eq(disputes.id, id))
    .for('update');
  return row;
}

export async function lockByPaystackId(tx: Tx, paystackDisputeId: number) {
  const [row] = await tx
    .select(disputeColumns)
    .from(disputes)
    .where(eq(disputes.paystackDisputeId, paystackDisputeId))
    .for('update');
  return row;
}

/** Idempotent per Paystack dispute (unique paystack_dispute_id); undefined when it already exists. */
export async function insertDispute(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    orderId: string;
    paymentAttemptId: string;
    paystackDisputeId: number;
    category: string | null;
    amountKobo: number;
    status: DisputeStatus;
    dueAt: Date;
    now: Date;
  },
) {
  const { now, ...values } = row;
  const created = await tx
    .insert(disputes)
    .values({ ...values, liability: 'store', createdAt: now, updatedAt: now })
    .onConflictDoNothing({ target: disputes.paystackDisputeId })
    .returning({ id: disputes.id });
  return created[0]?.id;
}

export async function updateDispute(
  tx: Tx,
  id: string,
  patch: Partial<{
    status: DisputeStatus;
    dueAt: Date;
    evidenceSubmittedAt: Date;
    evidenceFiles: EvidenceFile[];
    resolvedAt: Date;
  }>,
  now: Date,
) {
  await tx
    .update(disputes)
    .set({ ...patch, updatedAt: now })
    .where(eq(disputes.id, id));
}

/** disputes.deadline_watch: open disputes without evidence. */
export async function openWithoutEvidence(tx: Tx) {
  return tx
    .select(disputeColumns)
    .from(disputes)
    .where(and(eq(disputes.status, 'open'), sql`${disputes.evidenceSubmittedAt} IS NULL`))
    .orderBy(disputes.dueAt);
}

export type ListRow = {
  id: string;
  order_id: string;
  order_number: string;
  amount_kobo: string | number;
  status: DisputeStatus;
  due_at: Date | string;
  evidence_submitted_at: Date | string | null;
  liability: 'store' | 'skipa';
  category: string | null;
  created_at: Date | string;
  organisation_id: string;
  store_name: string;
  branch_id: string;
  branch_name: string;
  paystack_dispute_id: string | number;
  resolved_at: Date | string | null;
  evidence_attempts: number;
  evidence_last_error: string | null;
  evidence_last_attempt_at: Date | string | null;
};

/** Store and admin lists, newest first; cursor on (created_at, id). */
export async function list(
  tx: Tx,
  filter: {
    branchIds?: readonly string[];
    statuses?: readonly string[];
    orderId?: string;
    before?: { createdAt: Date; id: string };
    limit: number;
  },
) {
  const where = [sql`true`];
  if (filter.branchIds)
    where.push(sql`o.branch_id = ANY(${`{${filter.branchIds.join(',')}}`}::uuid[])`);
  if (filter.statuses) where.push(sql`d.status = ANY(${`{${filter.statuses.join(',')}}`}::text[])`);
  if (filter.orderId) where.push(sql`d.order_id = ${filter.orderId}::uuid`);
  if (filter.before)
    where.push(
      sql`(d.created_at, d.id) < (${filter.before.createdAt.toISOString()}::timestamptz, ${filter.before.id}::uuid)`,
    );
  const result = await tx.execute<ListRow>(sql`
    SELECT d.id, d.order_id, o.order_number, d.amount_kobo, d.status, d.due_at,
           d.evidence_submitted_at, d.liability, d.category, d.created_at, d.organisation_id,
           og.name AS store_name, o.branch_id, b.name AS branch_name, d.paystack_dispute_id,
           d.resolved_at, d.evidence_attempts, d.evidence_last_error, d.evidence_last_attempt_at
      FROM disputes d
      JOIN orders o ON o.id = d.order_id
      JOIN organisations og ON og.id = d.organisation_id
      JOIN branches b ON b.id = o.branch_id
     WHERE ${sql.join(where, sql` AND `)}
     ORDER BY d.created_at DESC, d.id DESC
     LIMIT ${filter.limit + 1}`);
  return result.rows;
}

// ---- money: receivables and the reserve (AD-09, CS-04: every entry a new row) -------------------

export async function insertAdjustment(
  tx: Tx,
  row: {
    organisationId: string;
    branchId: string | null;
    orderId: string | null;
    kind: 'chargeback_receivable' | 'skipa_liability' | 'receivable_payment';
    amountKobo: number;
    reason: string;
    referencesId: string | null;
    createdBy: string | null;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx.insert(financialAdjustments).values({ ...values, createdAt: now });
}

export async function insertReserveEntry(
  tx: Tx,
  row: {
    entryType: 'top_up' | 'chargeback_debit' | 'recovery_credit' | 'adjustment';
    amountKobo: number;
    disputeId: string | null;
    note: string;
    createdBy: string | null;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx.insert(chargebackReserveLedger).values({ ...values, createdAt: now });
}

export async function reserveBalance(tx: Tx) {
  const [row] = await tx
    .select({ balance: sql<string>`coalesce(sum(${chargebackReserveLedger.amountKobo}), 0)` })
    .from(chargebackReserveLedger);
  return Number(row?.balance ?? 0);
}

export async function reserveEntries(tx: Tx, limit: number) {
  return tx
    .select({
      id: chargebackReserveLedger.id,
      entryType: chargebackReserveLedger.entryType,
      amountKobo: chargebackReserveLedger.amountKobo,
      note: chargebackReserveLedger.note,
      createdAt: chargebackReserveLedger.createdAt,
    })
    .from(chargebackReserveLedger)
    .orderBy(desc(chargebackReserveLedger.createdAt), desc(chargebackReserveLedger.id))
    .limit(limit);
}

/** One attempt to send a dispute's evidence to Paystack (gap 87); error null when it went. */
export async function recordEvidenceAttempt(tx: Tx, id: string, error: string | null, now: Date) {
  await tx
    .update(disputes)
    .set({
      evidenceAttempts: sql`${disputes.evidenceAttempts} + 1`,
      evidenceLastError: error,
      evidenceLastAttemptAt: now,
      updatedAt: now,
    })
    .where(eq(disputes.id, id));
}

/** Serialises payments against one store's balance, so two can't overpay it together. */
export async function lockReceivable(tx: Tx, organisationId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`receivable:${organisationId}`}))`);
}

/** What one store owes Skipa for lost chargebacks, less what it has paid. */
export async function receivableBalance(tx: Tx, organisationId: string) {
  const result = await tx.execute<{ balance: string }>(sql`
    SELECT coalesce(sum(amount_kobo), 0) AS balance FROM financial_adjustments
     WHERE organisation_id = ${organisationId}
       AND kind IN ('chargeback_receivable', 'receivable_payment')`);
  return Number(result.rows[0]?.balance ?? 0);
}

/** The chargebacks and payments behind stores' balances, newest first, up to `perStore` each. */
export async function receivableItems(
  tx: Tx,
  organisationIds: readonly string[],
  perStore: number,
) {
  if (organisationIds.length === 0) return [];
  const result = await tx.execute<{
    id: string;
    organisation_id: string;
    kind: 'chargeback_receivable' | 'receivable_payment';
    amount_kobo: string;
    reason: string;
    dispute_id: string | null;
    order_number: string | null;
    created_at: Date | string;
    created_by_name: string | null;
  }>(sql`
    SELECT x.* FROM (
      SELECT f.id, f.organisation_id, f.kind, f.amount_kobo, f.reason,
             d.id AS dispute_id, o.order_number, f.created_at, u.name AS created_by_name,
             row_number() OVER (PARTITION BY f.organisation_id
                                ORDER BY f.created_at DESC, f.id DESC) AS n
        FROM financial_adjustments f
        LEFT JOIN disputes d ON f.kind = 'chargeback_receivable' AND d.id = f.references_id
        LEFT JOIN orders o ON o.id = f.order_id
        LEFT JOIN users u ON u.id = f.created_by
       WHERE f.kind IN ('chargeback_receivable', 'receivable_payment')
         AND f.organisation_id = ANY(${`{${organisationIds.join(',')}}`}::uuid[])) x
     WHERE x.n <= ${perStore}
     ORDER BY x.created_at DESC, x.id DESC`);
  return result.rows;
}

/** What each store owes Skipa for lost chargebacks, less what it has paid (8.4). */
export async function receivables(tx: Tx) {
  const result = await tx.execute<{
    organisation_id: string;
    store_name: string;
    balance_kobo: string;
    open_items: string;
  }>(sql`
    SELECT f.organisation_id, og.name AS store_name,
           sum(f.amount_kobo) AS balance_kobo,
           count(*) FILTER (WHERE f.kind = 'chargeback_receivable') AS open_items
      FROM financial_adjustments f
      JOIN organisations og ON og.id = f.organisation_id
     WHERE f.kind IN ('chargeback_receivable', 'receivable_payment')
     GROUP BY f.organisation_id, og.name
    HAVING sum(f.amount_kobo) <> 0
     ORDER BY sum(f.amount_kobo) DESC`);
  return result.rows;
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string | null;
    action: string;
    targetType: string;
    targetId: string | null;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
  },
) {
  await tx
    .insert(auditLogInAudit)
    .values({ actorType: 'user', ipHash: null, branchId: null, ...row });
}
