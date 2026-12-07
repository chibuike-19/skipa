// Only this file touches the receipts tables: receipts, receipt_deliveries (and the receipt
// counter in branch_counters). Reading a receipt also reads its order, lines and payment (owned by
// payments) and the store's names, read-only, in one query each.
import { and, eq, isNull, sql } from 'drizzle-orm';

import { receiptDeliveries, receipts } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

/** Gap-free per-branch receipt numbers (LK-04822), locked until the transaction ends. */
export async function nextReceiptNumber(tx: Tx, branchId: string): Promise<number> {
  const result = await tx.execute<{ value: string }>(sql`
    INSERT INTO branch_counters (branch_id, counter, next_value) VALUES (${branchId}, 'receipt', 2)
    ON CONFLICT (branch_id, counter)
      DO UPDATE SET next_value = branch_counters.next_value + 1
    RETURNING next_value - 1 AS value`);
  const row = result.rows[0];
  if (!row) throw new Error('receipt counter returned no row');
  return Number(row.value);
}

export async function insertReceipt(
  tx: Tx,
  row: {
    id: string;
    orderId: string;
    organisationId: string;
    branchId: string;
    receiptNumber: string;
    issuedAt: Date;
    exitTokenId: string;
    exitValidUntil: Date;
    disputeEvidence: unknown;
  },
) {
  await tx.insert(receipts).values(row);
}

/** What a chargeback answer needs from the receipt (PY-06, PY-09). */
export async function evidenceOfOrder(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    id: string;
    receipt_number: string;
    issued_at: Date | string;
    dispute_evidence: unknown;
    branch_name: string;
    store_name: string;
  }>(sql`
    SELECT r.id, r.receipt_number, r.issued_at, r.dispute_evidence,
           b.name AS branch_name, og.name AS store_name
      FROM receipts r
      JOIN branches b ON b.id = r.branch_id
      JOIN organisations og ON og.id = r.organisation_id
     WHERE r.order_id = ${orderId}`);
  return result.rows[0];
}

export async function receiptOfOrder(tx: Tx, orderId: string) {
  const [row] = await tx
    .select({ id: receipts.id, receiptNumber: receipts.receiptNumber })
    .from(receipts)
    .where(eq(receipts.orderId, orderId));
  return row;
}

export type ReceiptDetail = {
  id: string;
  receipt_number: string;
  order_id: string;
  organisation_id: string;
  branch_id: string;
  branch_name: string;
  store_name: string;
  issued_at: Date;
  exit_token_id: string;
  exit_valid_until: Date;
  exit_token_used_at: Date | null;
  rating: number | null;
  device_id: string;
  shopper_id: string | null;
  order_status: string;
  item_count: number;
  total_kobo: string;
  channel: string | null;
  card_last4: string | null;
  paystack_reference: string | null;
};

type Raw<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K];
};
const date = (v: string) => new Date(v);

export async function receiptDetail(tx: Tx, receiptId: string): Promise<ReceiptDetail | undefined> {
  const result = await tx.execute<Raw<ReceiptDetail>>(sql`
    SELECT r.id, r.receipt_number, r.order_id, r.organisation_id, r.branch_id,
           b.name AS branch_name, og.name AS store_name, r.issued_at, r.exit_token_id,
           r.exit_valid_until, r.exit_token_used_at, r.rating,
           o.device_id, o.shopper_id, o.status AS order_status, o.item_count, o.total_kobo,
           coalesce(a.channel_paid, a.channel_requested) AS channel, a.card_last4,
           a.reference AS paystack_reference
      FROM receipts r
      JOIN orders o ON o.id = r.order_id
      JOIN branches b ON b.id = r.branch_id
      JOIN organisations og ON og.id = r.organisation_id
      LEFT JOIN payment_attempts a ON a.order_id = o.id AND a.status = 'success'
     WHERE r.id = ${receiptId}`);
  const row = result.rows[0];
  return (
    row && {
      ...row,
      issued_at: date(row.issued_at),
      exit_valid_until: date(row.exit_valid_until),
      exit_token_used_at: row.exit_token_used_at === null ? null : date(row.exit_token_used_at),
    }
  );
}

export async function receiptLines(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    id: string;
    name: string;
    barcode: string | null;
    quantity: number;
    unit_price_kobo: string;
    line_total_kobo: string;
    category_name: string;
  }>(sql`
    SELECT id, name, barcode, quantity, unit_price_kobo, line_total_kobo, category_name
      FROM order_items WHERE order_id = ${orderId} ORDER BY id`);
  return result.rows;
}

/** Receipts of a shopper (every store) or of a device (guest), newest first (SH-21, SH-30). */
export async function receiptsOf(
  tx: Tx,
  owner: { shopperId: string } | { deviceId: string },
  filter: { organisationId?: string; before?: { issuedAt: Date; id: string }; limit: number },
) {
  const who =
    'shopperId' in owner
      ? sql`o.shopper_id = ${owner.shopperId}`
      : sql`o.device_id = ${owner.deviceId}`;
  const org =
    filter.organisationId === undefined
      ? sql``
      : sql`AND r.organisation_id = ${filter.organisationId}`;
  const page =
    filter.before === undefined
      ? sql``
      : sql`AND (r.issued_at, r.id) < (${filter.before.issuedAt.toISOString()}::timestamptz, ${filter.before.id}::uuid)`;
  const result = await tx.execute<{
    id: string;
    receipt_number: string;
    store_name: string;
    branch_name: string;
    issued_at: string;
    total_kobo: string;
    status: string;
    item_count: number;
    channel: string | null;
  }>(sql`
    SELECT r.id, r.receipt_number, og.name AS store_name, b.name AS branch_name, r.issued_at,
           o.total_kobo, o.status, o.item_count,
           (SELECT coalesce(a.channel_paid, a.channel_requested) FROM payment_attempts a
             WHERE a.order_id = o.id AND a.status = 'success') AS channel
      FROM receipts r
      JOIN orders o ON o.id = r.order_id
      JOIN branches b ON b.id = r.branch_id
      JOIN organisations og ON og.id = r.organisation_id
     WHERE ${who} ${org} ${page}
     ORDER BY r.issued_at DESC, r.id DESC
     LIMIT ${filter.limit}`);
  return result.rows.map((r) => ({ ...r, issued_at: date(r.issued_at) }));
}

export async function saveRating(
  tx: Tx,
  receiptId: string,
  rating: { score: number; comment: string | null; now: Date },
) {
  await tx
    .update(receipts)
    .set({ rating: rating.score, ratingComment: rating.comment, ratedAt: rating.now })
    .where(eq(receipts.id, receiptId));
}

export async function insertDelivery(
  tx: Tx,
  row: {
    receiptId: string;
    organisationId: string;
    destinationMasked: string;
    trigger: 'auto_opt_in' | 'shopper_request';
    notificationId: string;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx.insert(receiptDeliveries).values({ ...values, createdAt: now });
}

// ---- exit (EX-01–03) ----------------------------------------------------------------------------

const exitColumns = {
  id: receipts.id,
  orderId: receipts.orderId,
  organisationId: receipts.organisationId,
  branchId: receipts.branchId,
  receiptNumber: receipts.receiptNumber,
  issuedAt: receipts.issuedAt,
  exitValidUntil: receipts.exitValidUntil,
  exitTokenUsedAt: receipts.exitTokenUsedAt,
};
export type ExitReceipt = NonNullable<Awaited<ReturnType<typeof lockByExitToken>>>;

export async function lockByExitToken(tx: Tx, exitTokenId: string) {
  const [row] = await tx
    .select(exitColumns)
    .from(receipts)
    .where(eq(receipts.exitTokenId, exitTokenId))
    .for('update');
  return row;
}

export async function lockByNumber(tx: Tx, branchId: string, receiptNumber: string) {
  const [row] = await tx
    .select(exitColumns)
    .from(receipts)
    .where(and(eq(receipts.branchId, branchId), eq(receipts.receiptNumber, receiptNumber)))
    .for('update');
  return row;
}

export async function forExitById(tx: Tx, id: string) {
  const [row] = await tx.select(exitColumns).from(receipts).where(eq(receipts.id, id));
  return row;
}

/** Single use (Q02, RCPT-002): only the first claim wins. */
export async function claimExit(tx: Tx, receiptId: string, checkId: string, now: Date) {
  const claimed = await tx
    .update(receipts)
    .set({ exitTokenUsedAt: now, exitTokenUsedByCheck: checkId })
    .where(and(eq(receipts.id, receiptId), isNull(receipts.exitTokenUsedAt)))
    .returning({ id: receipts.id });
  return claimed.length === 1;
}
