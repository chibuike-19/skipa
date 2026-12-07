// Only this file touches refunds and refund_status_history.
import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';

import { auditLogInAudit, refunds, refundStatusHistory } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type RefundStatus = 'requested' | 'awaiting_head_office' | 'approved' | 'declined' | 'paid';

const refundColumns = {
  id: refunds.id,
  organisationId: refunds.organisationId,
  branchId: refunds.branchId,
  orderId: refunds.orderId,
  origin: refunds.origin,
  requestedByShopperId: refunds.requestedByShopperId,
  requestedByDeviceId: refunds.requestedByDeviceId,
  requestedByUserId: refunds.requestedByUserId,
  reason: refunds.reason,
  note: refunds.note,
  amountKobo: refunds.amountKobo,
  status: sql<RefundStatus>`${refunds.status}`,
  needsHeadOffice: refunds.needsHeadOffice,
  approvedBy: refunds.approvedBy,
  approvedAt: refunds.approvedAt,
  headOfficeApprovedBy: refunds.headOfficeApprovedBy,
  declinedBy: refunds.declinedBy,
  declineReason: refunds.declineReason,
  paymentMethod: refunds.paymentMethod,
  paymentReference: refunds.paymentReference,
  paidAt: refunds.paidAt,
  recordedBy: refunds.recordedBy,
  recordedAt: refunds.recordedAt,
  supportTicketId: refunds.supportTicketId,
  contactDetailId: refunds.contactDetailId,
  createdAt: refunds.createdAt,
  liability: sql<'store' | 'skipa'>`${refunds.liability}`,
};
export type RefundRow = NonNullable<Awaited<ReturnType<typeof refundById>>>;

export async function refundById(tx: Tx, id: string) {
  const [row] = await tx.select(refundColumns).from(refunds).where(eq(refunds.id, id));
  return row;
}

export async function lockRefund(tx: Tx, id: string) {
  const [row] = await tx
    .select(refundColumns)
    .from(refunds)
    .where(eq(refunds.id, id))
    .for('update');
  return row;
}

/** The order's live refund (one per order: `one_live_refund_per_order`), else its latest. */
export async function refundOfOrder(tx: Tx, orderId: string) {
  const [row] = await tx
    .select(refundColumns)
    .from(refunds)
    .where(eq(refunds.orderId, orderId))
    .orderBy(sql`${refunds.status} = 'declined'`, desc(refunds.createdAt))
    .limit(1);
  return row;
}

export async function liveRefundOfOrder(tx: Tx, orderId: string) {
  const [row] = await tx
    .select(refundColumns)
    .from(refunds)
    .where(and(eq(refunds.orderId, orderId), sql`${refunds.status} <> 'declined'`));
  return row;
}

export async function insertRefund(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    branchId: string;
    orderId: string;
    origin: 'shopper_request' | 'store_initiated';
    requestedByShopperId: string | null;
    requestedByDeviceId: string | null;
    requestedByUserId: string | null;
    reason: string;
    note: string | null;
    amountKobo: number;
    status: RefundStatus;
    needsHeadOffice: boolean;
    approvedBy: string | null;
    approvedAt: Date | null;
    headOfficeApprovedBy: string | null;
    contactDetailId: string | null;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx.insert(refunds).values({ ...values, createdAt: now, updatedAt: now });
}

export async function updateRefund(
  tx: Tx,
  id: string,
  patch: Partial<{
    status: RefundStatus;
    approvedBy: string;
    approvedAt: Date;
    headOfficeApprovedBy: string;
    declinedBy: string;
    declineReason: string;
    paymentMethod: string;
    paymentReference: string | null;
    paidAt: Date;
    recordedBy: string;
    recordedAt: Date;
  }>,
  now: Date,
) {
  await tx
    .update(refunds)
    .set({ ...patch, updatedAt: now })
    .where(eq(refunds.id, id));
}

/** Every change of refund status leaves a row (append-only, AD §7.1). */
export async function insertHistory(
  tx: Tx,
  row: {
    refundId: string;
    organisationId: string;
    fromStatus: RefundStatus | null;
    toStatus: RefundStatus;
    actorType: 'shopper' | 'device' | 'user' | 'job';
    actorId: string | null;
    note: string | null;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx.insert(refundStatusHistory).values({ ...values, createdAt: now });
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string;
    branchId: string;
    action: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
  },
) {
  await tx.insert(auditLogInAudit).values({
    actorType: 'user',
    targetType: 'refund',
    ipHash: null,
    ...row,
  });
}

/** Store list (PY-07): newest first, cursor on (created_at, id). */
export async function listForBranches(
  tx: Tx,
  query: {
    branchIds: string[];
    statuses: RefundStatus[] | undefined;
    before: { createdAt: Date; id: string } | undefined;
    limit: number;
  },
) {
  const conditions = [inArray(refunds.branchId, query.branchIds)];
  if (query.statuses) conditions.push(inArray(refunds.status, query.statuses));
  if (query.before)
    conditions.push(
      or(
        lt(refunds.createdAt, query.before.createdAt),
        and(eq(refunds.createdAt, query.before.createdAt), lt(refunds.id, query.before.id)),
      ) ?? sql`false`,
    );
  return tx
    .select(refundColumns)
    .from(refunds)
    .where(and(...conditions))
    .orderBy(desc(refunds.createdAt), desc(refunds.id))
    .limit(query.limit + 1);
}

/** The super admin's list (gap 86): every store, by status, store and who pays. */
export async function listAll(
  tx: Tx,
  query: {
    organisationId: string | undefined;
    statuses: RefundStatus[] | undefined;
    liability: 'store' | 'skipa' | undefined;
    before: { createdAt: Date; id: string } | undefined;
    limit: number;
  },
) {
  const conditions = [sql`true`];
  if (query.organisationId) conditions.push(eq(refunds.organisationId, query.organisationId));
  if (query.statuses) conditions.push(inArray(refunds.status, query.statuses));
  if (query.liability) conditions.push(eq(refunds.liability, query.liability));
  if (query.before)
    conditions.push(
      or(
        lt(refunds.createdAt, query.before.createdAt),
        and(eq(refunds.createdAt, query.before.createdAt), lt(refunds.id, query.before.id)),
      ) ?? sql`false`,
    );
  return tx
    .select(refundColumns)
    .from(refunds)
    .where(and(...conditions))
    .orderBy(desc(refunds.createdAt), desc(refunds.id))
    .limit(query.limit + 1);
}

/** Store and branch names for the super admin's list. */
export async function storeNames(tx: Tx, refundIds: readonly string[]) {
  if (refundIds.length === 0) return new Map<string, { storeName: string; branchName: string }>();
  const result = await tx.execute<{ id: string; store_name: string; branch_name: string }>(sql`
    SELECT r.id, og.name AS store_name, b.name AS branch_name
      FROM refunds r JOIN organisations og ON og.id = r.organisation_id
      JOIN branches b ON b.id = r.branch_id
     WHERE r.id = ANY(${`{${refundIds.join(',')}}`}::uuid[])`);
  return new Map(
    result.rows.map((r) => [r.id, { storeName: r.store_name, branchName: r.branch_name }]),
  );
}

/** refunds.record_reminder: approved before `approvedBefore` and still not recorded (PAY-022). */
export async function approvedNotRecorded(tx: Tx, approvedBefore: Date) {
  return tx
    .select(refundColumns)
    .from(refunds)
    .where(
      and(
        eq(refunds.status, 'approved'),
        lt(refunds.approvedAt, approvedBefore),
        isNull(refunds.recordedAt),
      ),
    )
    .orderBy(refunds.approvedAt);
}

/**
 * For the store's list: per refund, its branch's name, the order's shopper (for the label),
 * how many Paystack charges succeeded and the latest exit check's result.
 */
export async function storeContext(tx: Tx, refundIds: readonly string[]) {
  if (refundIds.length === 0) return new Map<string, StoreContext>();
  const result = await tx.execute<{
    id: string;
    branch_name: string;
    shopper_id: string | null;
    charges: number;
    exit_result: StoreContext['exitResult'];
  }>(sql`
    SELECT r.id, b.name AS branch_name, o.shopper_id,
           (SELECT count(*)::int FROM payment_attempts a
             WHERE a.order_id = r.order_id AND a.status = 'success') AS charges,
           (SELECT e.result FROM exit_checks e
             WHERE e.order_id = r.order_id AND e.result IS NOT NULL
             ORDER BY e.started_at DESC LIMIT 1) AS exit_result
      FROM refunds r JOIN branches b ON b.id = r.branch_id JOIN orders o ON o.id = r.order_id
     WHERE r.id = ANY(${`{${refundIds.join(',')}}`}::uuid[])`);
  return new Map(
    result.rows.map((r) => [
      r.id,
      {
        branchName: r.branch_name,
        shopperId: r.shopper_id,
        successfulCharges: r.charges,
        exitResult: r.exit_result,
      },
    ]),
  );
}

export interface StoreContext {
  branchName: string;
  shopperId: string | null;
  successfulCharges: number;
  exitResult: 'clear' | 'match' | 'mismatch' | 'invalid' | 'abandoned' | null;
}
