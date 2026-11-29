// Only this file touches the payments tables: orders, order_items, order_status_history,
// payment_attempts (and the order counter in branch_counters).
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';

import { orderItems, orders, orderStatusHistory, paymentAttempts } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type OrderStatus =
  | 'created'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'exited'
  | 'refund_requested'
  | 'awaiting_head_office'
  | 'refunded'
  | 'partially_refunded'
  | 'disputed'
  | 'chargeback_won'
  | 'chargeback_lost';

export type Channel = 'card' | 'bank_transfer' | 'ussd';
export type AttemptStatus =
  'initialized' | 'pending' | 'success' | 'failed' | 'abandoned' | 'superseded';

const orderColumns = {
  id: orders.id,
  organisationId: orders.organisationId,
  branchId: orders.branchId,
  sessionId: orders.sessionId,
  deviceId: orders.deviceId,
  shopperId: orders.shopperId,
  orderNumber: orders.orderNumber,
  status: sql<OrderStatus>`${orders.status}`,
  itemCount: orders.itemCount,
  totalKobo: orders.totalKobo,
  platformFeeBps: orders.platformFeeBps,
  platformFeeKobo: orders.platformFeeKobo,
  paidAt: orders.paidAt,
  exitValidUntil: orders.exitValidUntil,
  createdAt: orders.createdAt,
};
export type OrderRow = NonNullable<Awaited<ReturnType<typeof orderById>>>;

/**
 * Gap-free per-branch numbers (SKP-LK-04815): the counter row is locked until the transaction
 * ends, so two orders never share a number and a rolled-back order gives its number back.
 */
export async function nextOrderNumber(tx: Tx, branchId: string): Promise<number> {
  const result = await tx.execute<{ value: string }>(sql`
    INSERT INTO branch_counters (branch_id, counter, next_value) VALUES (${branchId}, 'order', 2)
    ON CONFLICT (branch_id, counter)
      DO UPDATE SET next_value = branch_counters.next_value + 1
    RETURNING next_value - 1 AS value`);
  const row = result.rows[0];
  if (!row) throw new Error('order counter returned no row');
  return Number(row.value);
}

export async function orderByDeviceKey(tx: Tx, deviceId: string, idempotencyKey: string) {
  const [row] = await tx
    .select(orderColumns)
    .from(orders)
    .where(and(eq(orders.deviceId, deviceId), eq(orders.idempotencyKey, idempotencyKey)));
  return row;
}

export async function orderById(tx: Tx, id: string) {
  const [row] = await tx.select(orderColumns).from(orders).where(eq(orders.id, id));
  return row;
}

export async function lockOrder(tx: Tx, id: string) {
  const [row] = await tx.select(orderColumns).from(orders).where(eq(orders.id, id)).for('update');
  return row;
}

export async function insertOrder(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    branchId: string;
    sessionId: string;
    deviceId: string;
    shopperId: string | null;
    orderNumber: string;
    itemCount: number;
    totalKobo: number;
    platformFeeBps: number;
    platformFeeKobo: number;
    idempotencyKey: string;
    now: Date;
  },
) {
  const { now, ...values } = row;
  // ON CONFLICT: the same device and key raced past the idempotency check; the first one wins.
  const inserted = await tx
    .insert(orders)
    .values({ ...values, status: 'created', createdAt: now, updatedAt: now })
    .onConflictDoNothing({ target: [orders.deviceId, orders.idempotencyKey] })
    .returning({ id: orders.id });
  return inserted.length === 1;
}

export async function insertOrderItems(
  tx: Tx,
  rows: readonly {
    orderId: string;
    organisationId: string;
    productId: string;
    barcode: string | null;
    name: string;
    categoryId: string | null;
    categoryName: string;
    checkLevel: string;
    extraChecks: boolean;
    unitPriceKobo: number;
    quantity: number;
    lineTotalKobo: number;
    weightGrams: number;
  }[],
) {
  if (rows.length > 0) await tx.insert(orderItems).values([...rows]);
}

export async function itemsOf(tx: Tx, orderId: string) {
  return tx
    .select({
      id: orderItems.id,
      productId: orderItems.productId,
      name: orderItems.name,
      barcode: orderItems.barcode,
      quantity: orderItems.quantity,
      unitPriceKobo: orderItems.unitPriceKobo,
      lineTotalKobo: orderItems.lineTotalKobo,
      categoryName: orderItems.categoryName,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.id));
}

/** CS-01: every change of order status leaves a row with who, when and the request. */
export async function setStatus(
  tx: Tx,
  order: { id: string; organisationId: string; status: OrderStatus | null },
  to: OrderStatus,
  actor: {
    type: 'shopper' | 'user' | 'paystack' | 'job' | 'system';
    id: string | null;
    reason?: string;
  },
  requestId: string | null,
  now: Date,
) {
  if (order.status !== null)
    await tx.update(orders).set({ status: to, updatedAt: now }).where(eq(orders.id, order.id));
  await tx.insert(orderStatusHistory).values({
    orderId: order.id,
    organisationId: order.organisationId,
    fromStatus: order.status,
    toStatus: to,
    actorType: actor.type,
    actorId: actor.id,
    reason: actor.reason ?? null,
    requestId,
    createdAt: now,
  });
}

// ---- payment attempts --------------------------------------------------------------------------

const attemptColumns = {
  id: paymentAttempts.id,
  orderId: paymentAttempts.orderId,
  reference: paymentAttempts.reference,
  idempotencyKey: paymentAttempts.idempotencyKey,
  channel: sql<Channel>`${paymentAttempts.channelRequested}`,
  amountKobo: paymentAttempts.amountKobo,
  status: sql<AttemptStatus>`${paymentAttempts.status}`,
  accessCode: paymentAttempts.paystackAccessCode,
  createdAt: paymentAttempts.createdAt,
};
export type AttemptRow = Awaited<ReturnType<typeof attemptsOf>>[number];

export async function attemptsOf(tx: Tx, orderId: string) {
  return tx
    .select(attemptColumns)
    .from(paymentAttempts)
    .where(eq(paymentAttempts.orderId, orderId))
    .orderBy(asc(paymentAttempts.createdAt), asc(paymentAttempts.id));
}

export async function attemptCount(tx: Tx, orderId: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(paymentAttempts)
    .where(eq(paymentAttempts.orderId, orderId));
  return row?.n ?? 0;
}

export async function attemptById(tx: Tx, id: string) {
  const [row] = await tx
    .select(attemptColumns)
    .from(paymentAttempts)
    .where(eq(paymentAttempts.id, id));
  return row;
}

export async function insertAttempt(
  tx: Tx,
  row: {
    id: string;
    orderId: string;
    organisationId: string;
    reference: string;
    idempotencyKey: string;
    channel: Channel;
    amountKobo: number;
    subaccountCode: string;
    transactionChargeKobo: number;
    now: Date;
  },
) {
  await tx.insert(paymentAttempts).values({
    id: row.id,
    orderId: row.orderId,
    organisationId: row.organisationId,
    reference: row.reference,
    idempotencyKey: row.idempotencyKey,
    channelRequested: row.channel,
    amountKobo: row.amountKobo,
    subaccountCode: row.subaccountCode,
    transactionChargeKobo: row.transactionChargeKobo,
    status: 'initialized',
    createdAt: row.now,
    updatedAt: row.now,
  });
}

export async function attemptInitialised(tx: Tx, id: string, accessCode: string, now: Date) {
  await tx
    .update(paymentAttempts)
    .set({ status: 'pending', paystackAccessCode: accessCode, updatedAt: now })
    .where(and(eq(paymentAttempts.id, id), eq(paymentAttempts.status, 'initialized')));
}

export async function setAttemptStatus(
  tx: Tx,
  ids: readonly string[],
  status: 'failed' | 'superseded',
  now: Date,
  gatewayResponse?: string,
) {
  if (ids.length === 0) return;
  await tx
    .update(paymentAttempts)
    .set({
      status,
      updatedAt: now,
      ...(gatewayResponse !== undefined && { gatewayResponse }),
    })
    .where(
      and(
        inArray(paymentAttempts.id, [...ids]),
        inArray(paymentAttempts.status, ['initialized', 'pending']),
      ),
    );
}
