// Only this file touches the payments tables: orders, order_items, order_status_history,
// payment_attempts (and the order counter in branch_counters).
import { and, asc, count, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';

import {
  orderItems,
  orders,
  orderStatusHistory,
  paymentAttempts,
  paystackCalls,
  paystackEvents,
  strayCharges,
} from '../../db/schema.ts';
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
  exitedAt: orders.exitedAt,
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
      checkLevel: sql<'standard' | 'extra'>`${orderItems.checkLevel}`,
      extraChecks: orderItems.extraChecks,
      weightGrams: orderItems.weightGrams,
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
  subaccountCode: paymentAttempts.subaccountCode,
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

export async function lockAttemptByReference(tx: Tx, reference: string) {
  const [row] = await tx
    .select(attemptColumns)
    .from(paymentAttempts)
    .where(eq(paymentAttempts.reference, reference))
    .for('update');
  return row;
}

export async function attemptByReference(tx: Tx, reference: string) {
  const [row] = await tx
    .select({ ...attemptColumns, orderId: paymentAttempts.orderId })
    .from(paymentAttempts)
    .where(eq(paymentAttempts.reference, reference));
  return row;
}

export async function countVerify(tx: Tx, id: string) {
  await tx
    .update(paymentAttempts)
    .set({ verifyAttempts: sql`${paymentAttempts.verifyAttempts} + 1` })
    .where(eq(paymentAttempts.id, id));
}

export type VerifiedVia = 'webhook' | 'poll' | 'client_nudge' | 'reconciliation';

/** What Paystack told us about a charge, kept on the attempt (PY-06 evidence, reconciliation). */
export async function recordCharge(
  tx: Tx,
  id: string,
  charge: {
    status: AttemptStatus;
    transactionId: number;
    channelPaid: string | null;
    feesKobo: number | null;
    gatewayResponse: string | null;
    cardBin: string | null;
    cardLast4: string | null;
    cardBrand: string | null;
    paidAt: Date | null;
    via: VerifiedVia;
    now: Date;
  },
) {
  await tx
    .update(paymentAttempts)
    .set({
      status: charge.status,
      paystackTransactionId: charge.transactionId,
      channelPaid: charge.channelPaid,
      paystackFeesKobo: charge.feesKobo,
      gatewayResponse: charge.gatewayResponse,
      cardBin: charge.cardBin !== null && /^\d{6}$/.test(charge.cardBin) ? charge.cardBin : null,
      cardLast4:
        charge.cardLast4 !== null && /^\d{4}$/.test(charge.cardLast4) ? charge.cardLast4 : null,
      cardBrand: charge.cardBrand,
      paidAt: charge.paidAt,
      verifiedAt: charge.now,
      verifiedVia: charge.via,
      updatedAt: charge.now,
    })
    .where(eq(paymentAttempts.id, id));
}

/** A final unsuccessful outcome for an attempt still open. */
export async function closeAttempt(
  tx: Tx,
  id: string,
  status: 'failed' | 'abandoned',
  gatewayResponse: string | null,
  via: VerifiedVia | null,
  now: Date,
) {
  await tx
    .update(paymentAttempts)
    .set({
      status,
      gatewayResponse,
      ...(via !== null && { verifiedAt: now, verifiedVia: via }),
      updatedAt: now,
    })
    .where(
      and(eq(paymentAttempts.id, id), inArray(paymentAttempts.status, ['initialized', 'pending'])),
    );
}

export async function markPaid(
  tx: Tx,
  id: string,
  paid: { paidAt: Date; exitValidUntil: Date; now: Date },
) {
  await tx
    .update(orders)
    .set({ paidAt: paid.paidAt, exitValidUntil: paid.exitValidUntil, updatedAt: paid.now })
    .where(eq(orders.id, id));
}

/** Open attempts between 10 minutes and 24 hours old: verified by the sweep (PY-03). */
export async function attemptsToSweep(tx: Tx, now: Date, limit = 500) {
  return tx
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(
      and(
        inArray(paymentAttempts.status, ['initialized', 'pending']),
        lt(paymentAttempts.createdAt, new Date(now.getTime() - 10 * 60_000)),
        gte(paymentAttempts.createdAt, new Date(now.getTime() - 24 * 3_600_000)),
      ),
    )
    .orderBy(asc(paymentAttempts.createdAt))
    .limit(limit);
}

/** Open attempts past 24 hours: expired. */
export async function expiredAttempts(tx: Tx, now: Date, limit = 500) {
  return tx
    .select({ id: paymentAttempts.id, reference: paymentAttempts.reference })
    .from(paymentAttempts)
    .where(
      and(
        inArray(paymentAttempts.status, ['initialized', 'pending']),
        lt(paymentAttempts.createdAt, new Date(now.getTime() - 24 * 3_600_000)),
      ),
    )
    .limit(limit);
}

// ---- stray charges (IR-02) ---------------------------------------------------------------------

export async function insertStrayCharge(
  tx: Tx,
  row: {
    organisationId: string;
    orderId: string;
    paymentAttemptId: string;
    reference: string;
    amountKobo: number;
    cause: 'duplicate_charge' | 'superseded_attempt' | 'amount_mismatch' | 'order_not_payable';
    now: Date;
  },
) {
  const { now, ...values } = row;
  const inserted = await tx
    .insert(strayCharges)
    .values({ ...values, detectedAt: now })
    .onConflictDoNothing({ target: strayCharges.reference })
    .returning({ id: strayCharges.id });
  return inserted.length === 1;
}

// ---- webhook events (PY-04) --------------------------------------------------------------------

export async function insertEvent(
  tx: Tx,
  row: {
    dedupeKey: string;
    eventType: string;
    reference: string | null;
    payload: unknown;
    requestId: string | null;
  },
) {
  const [inserted] = await tx
    .insert(paystackEvents)
    .values({ ...row, signatureValid: true })
    .onConflictDoNothing({ target: paystackEvents.dedupeKey })
    .returning({ id: paystackEvents.id });
  return inserted?.id;
}

export async function eventById(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: paystackEvents.id,
      eventType: paystackEvents.eventType,
      reference: paystackEvents.reference,
      payload: paystackEvents.payload,
      processedAt: paystackEvents.processedAt,
    })
    .from(paystackEvents)
    .where(eq(paystackEvents.id, id));
  return row;
}

export async function finishEvent(tx: Tx, id: string, error: string | null, now: Date) {
  await tx
    .update(paystackEvents)
    .set(error === null ? { processedAt: now, processError: null } : { processError: error })
    .where(eq(paystackEvents.id, id));
}

// ---- Paystack call outcomes (NF-05 breaker) ----------------------------------------------------

export type PaystackOperation = 'initialize' | 'verify' | 'probe';

export async function recordCall(
  tx: Tx,
  call: { operation: PaystackOperation; ok: boolean; timeout: boolean; at: Date },
) {
  await tx.insert(paystackCalls).values(call);
}

/** Initialise and verify calls since `since` (probes are the breaker's own and do not count). */
export async function callsSince(tx: Tx, since: Date) {
  const [row] = await tx
    .select({
      total: count(),
      failed: sql<number>`count(*) FILTER (WHERE NOT ${paystackCalls.ok})::int`,
    })
    .from(paystackCalls)
    .where(
      and(gte(paystackCalls.at, since), inArray(paystackCalls.operation, ['initialize', 'verify'])),
    );
  return { total: row?.total ?? 0, failed: row?.failed ?? 0 };
}

export async function lastCalls(tx: Tx, since: Date, n: number) {
  return tx
    .select({ timeout: paystackCalls.timeout })
    .from(paystackCalls)
    .where(
      and(gte(paystackCalls.at, since), inArray(paystackCalls.operation, ['initialize', 'verify'])),
    )
    .orderBy(desc(paystackCalls.at))
    .limit(n);
}

export async function purgeCalls(tx: Tx, before: Date) {
  await tx.delete(paystackCalls).where(lt(paystackCalls.at, before));
}

/** One breaker tick at a time across processes, for the length of the transaction. */
export async function tryBreakerLock(tx: Tx): Promise<boolean> {
  const result = await tx.execute<{ locked: boolean }>(
    sql`SELECT pg_try_advisory_xact_lock(hashtext('payments.availability')) AS locked`,
  );
  return result.rows[0]?.locked === true;
}

export async function markExited(tx: Tx, id: string, now: Date) {
  await tx.update(orders).set({ exitedAt: now, updatedAt: now }).where(eq(orders.id, id));
}
