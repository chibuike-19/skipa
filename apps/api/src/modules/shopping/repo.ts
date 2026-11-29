// Only this file touches the shopping tables: shopping_sessions and unknown_barcodes.
import { and, eq, inArray, sql } from 'drizzle-orm';

import { shoppingSessions, unknownBarcodes } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

const sessionColumns = {
  id: shoppingSessions.id,
  organisationId: shoppingSessions.organisationId,
  branchId: shoppingSessions.branchId,
  deviceId: shoppingSessions.deviceId,
  shopperId: shoppingSessions.shopperId,
  status: shoppingSessions.status,
  endReason: shoppingSessions.endReason,
  cartItemCount: shoppingSessions.cartItemCount,
  cartValueKobo: shoppingSessions.cartValueKobo,
  lastActivityAt: shoppingSessions.lastActivityAt,
};
export type SessionRow = Awaited<ReturnType<typeof lockSession>> & object;

/** Open sessions of a device (at most one is expected; check-in closes others). */
export async function openSessionsOfDevice(tx: Tx, deviceId: string) {
  return tx
    .select(sessionColumns)
    .from(shoppingSessions)
    .where(
      and(
        eq(shoppingSessions.deviceId, deviceId),
        inArray(shoppingSessions.status, ['active', 'checkout']),
      ),
    )
    .for('update');
}

export async function deviceHasSessions(tx: Tx, deviceId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: shoppingSessions.id })
    .from(shoppingSessions)
    .where(eq(shoppingSessions.deviceId, deviceId))
    .limit(1);
  return row !== undefined;
}

export async function insertSession(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    branchId: string;
    deviceId: string;
    shopperId: string | null;
    qrCodeId: string;
    entryPoint: 'store_qr' | 'skipa_home_scan' | 'resume';
    status: 'active' | 'ended';
    endReason: 'switched_off' | null;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx.insert(shoppingSessions).values({
    ...values,
    startedAt: now,
    lastActivityAt: now,
    endedAt: row.status === 'ended' ? now : null,
  });
}

export async function sessionById(tx: Tx, id: string) {
  const [row] = await tx
    .select(sessionColumns)
    .from(shoppingSessions)
    .where(eq(shoppingSessions.id, id));
  return row;
}

export async function lockSession(tx: Tx, id: string) {
  const [row] = await tx
    .select(sessionColumns)
    .from(shoppingSessions)
    .where(eq(shoppingSessions.id, id))
    .for('update');
  return row;
}

export async function touchSession(tx: Tx, id: string, set: { shopperId?: string; now: Date }) {
  await tx
    .update(shoppingSessions)
    .set({
      lastActivityAt: set.now,
      ...(set.shopperId !== undefined && { shopperId: set.shopperId }),
    })
    .where(eq(shoppingSessions.id, id));
}

export async function saveCart(
  tx: Tx,
  id: string,
  cart: { itemCount: number; valueKobo: number; lastScreen: string | null; now: Date },
) {
  await tx
    .update(shoppingSessions)
    .set({
      cartItemCount: cart.itemCount,
      cartValueKobo: cart.valueKobo,
      ...(cart.lastScreen !== null && { lastScreen: cart.lastScreen }),
      lastActivityAt: cart.now,
    })
    .where(eq(shoppingSessions.id, id));
}

export async function endSession(
  tx: Tx,
  id: string,
  status: 'ended' | 'abandoned',
  reason: 'left' | 'timeout' | 'switched_off',
  now: Date,
) {
  await tx
    .update(shoppingSessions)
    .set({ status, endReason: reason, endedAt: now })
    .where(eq(shoppingSessions.id, id));
}

/** A payment started: the session waits for it and no longer times out (SH-03). */
export async function beginCheckout(tx: Tx, id: string, now: Date) {
  await tx
    .update(shoppingSessions)
    .set({ status: 'checkout', lastActivityAt: now })
    .where(and(eq(shoppingSessions.id, id), eq(shoppingSessions.status, 'active')));
}

/** The order was paid: the session is over (SH-03). */
export async function sessionPaid(tx: Tx, id: string, now: Date) {
  await tx
    .update(shoppingSessions)
    .set({ status: 'paid', endReason: 'paid', endedAt: now, lastActivityAt: now })
    .where(
      and(eq(shoppingSessions.id, id), inArray(shoppingSessions.status, ['active', 'checkout'])),
    );
}

/** The payment failed: the shopper is back to shopping, and the idle timeout applies again. */
export async function checkoutFailed(tx: Tx, id: string, now: Date) {
  await tx
    .update(shoppingSessions)
    .set({ status: 'active', lastActivityAt: now })
    .where(and(eq(shoppingSessions.id, id), eq(shoppingSessions.status, 'checkout')));
}

/**
 * sessions.timeout (SH-03): active sessions idle past their branch's session timeout end;
 * with items in the cart they count as abandoned. Sessions at checkout wait for the payment.
 */
export async function timeOutIdleSessions(tx: Tx, now: Date) {
  const at = sql`${now.toISOString()}::timestamptz`;
  const result = await tx.execute<{ id: string; branch_id: string; status: string }>(sql`
    UPDATE shopping_sessions s
       SET status = CASE WHEN s.cart_item_count > 0 THEN 'abandoned' ELSE 'ended' END,
           end_reason = 'timeout',
           ended_at = ${at}
     WHERE s.status = 'active'
       AND s.last_activity_at + make_interval(mins => coalesce(
             (SELECT bs.session_timeout_minutes FROM branch_settings bs
               WHERE bs.branch_id = s.branch_id), 60)) <= ${at}
    RETURNING s.id, s.branch_id, s.status`);
  return result.rows;
}

export async function insertUnknownBarcodes(
  tx: Tx,
  rows: readonly {
    organisationId: string;
    branchId: string;
    sessionId: string;
    barcode: string;
    reason: string;
    typed: boolean;
    scannedAt: Date;
    clientEventId: string;
  }[],
): Promise<number> {
  if (rows.length === 0) return 0;
  // Phones resend queued events after reconnecting; the client event ID makes that harmless.
  const inserted = await tx
    .insert(unknownBarcodes)
    .values([...rows])
    .onConflictDoNothing({ target: unknownBarcodes.clientEventId })
    .returning({ id: unknownBarcodes.id });
  return inserted.length;
}
