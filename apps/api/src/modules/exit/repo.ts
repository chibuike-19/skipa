// Only this file touches the exit tables: exit_plans, random_check_blocks, exit_checks,
// exit_check_items. Check logs and shift summaries also read the checker's name (users) and the
// order's paid time, read-only.
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';

import { exitCheckItems, exitChecks, exitPlans, randomCheckBlocks } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export async function lockBlock(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({
      ratePct: randomCheckBlocks.ratePct,
      blockSize: randomCheckBlocks.blockSize,
      selectedPositions: randomCheckBlocks.selectedPositions,
      nextPosition: randomCheckBlocks.nextPosition,
    })
    .from(randomCheckBlocks)
    .where(eq(randomCheckBlocks.branchId, branchId))
    .for('update');
  return row;
}

export async function saveBlock(
  tx: Tx,
  row: {
    branchId: string;
    organisationId: string;
    ratePct: number;
    blockSize: number;
    selectedPositions: number[];
    nextPosition: number;
    newBlock: boolean;
    now: Date;
  },
) {
  const values = {
    branchId: row.branchId,
    organisationId: row.organisationId,
    ratePct: row.ratePct,
    blockSize: row.blockSize,
    selectedPositions: row.selectedPositions,
    nextPosition: row.nextPosition,
    ...(row.newBlock && { blockStartedAt: row.now }),
  };
  await tx
    .insert(randomCheckBlocks)
    .values({ ...values, blockStartedAt: row.now })
    .onConflictDoUpdate({ target: randomCheckBlocks.branchId, set: values });
}

/**
 * A mismatch at the exit in the last `days` for this device or shopper (design rule, 6.3). Reads
 * the order's device and shopper through the check's order.
 */
export async function recentMismatch(
  tx: Tx,
  who: { deviceId: string; shopperId: string | null },
  since: Date,
): Promise<boolean> {
  const result = await tx.execute<{ found: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM exit_checks c JOIN orders o ON o.id = c.order_id
       WHERE c.result = 'mismatch' AND c.completed_at >= ${since.toISOString()}::timestamptz
         AND (o.device_id = ${who.deviceId}
              OR (${who.shopperId}::uuid IS NOT NULL AND o.shopper_id = ${who.shopperId}::uuid))
    ) AS found`);
  return result.rows[0]?.found === true;
}

export async function insertPlan(
  tx: Tx,
  row: {
    orderId: string;
    organisationId: string;
    flagged: boolean;
    randomCheck: boolean;
    randomRatePct: number;
    reasons: unknown;
    expectedWeightGrams: number;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx
    .insert(exitPlans)
    .values({ ...values, decidedAt: now })
    .onConflictDoNothing();
}

export async function planOf(tx: Tx, orderId: string) {
  const [row] = await tx
    .select({
      flagged: exitPlans.flagged,
      randomCheck: exitPlans.randomCheck,
      reasons: exitPlans.reasons,
      expectedWeightGrams: exitPlans.expectedWeightGrams,
    })
    .from(exitPlans)
    .where(eq(exitPlans.orderId, orderId));
  return row;
}

// ---- checks (EX-01–07) -------------------------------------------------------------------------

export interface NewCheck {
  id: string;
  organisationId: string;
  branchId: string;
  orderId: string | null;
  receiptId: string | null;
  checkerUserId: string;
  exitDeviceId: string | null;
  lookupMethod: 'qr' | 'receipt_number';
  lookupValueMasked: string;
  decision: 'clear' | 'flagged' | 'invalid';
  invalidReason: string | null;
  randomCheck: boolean;
  flagReasons: string[];
  expectedWeightGrams: number | null;
  /** Clear and invalid checks are complete when created. */
  result: 'clear' | 'invalid' | null;
  now: Date;
}

export async function insertCheck(tx: Tx, c: NewCheck) {
  const { now, ...values } = c;
  await tx.insert(exitChecks).values({
    ...values,
    mismatchReasons: [],
    startedAt: now,
    completedAt: c.result === null ? null : now,
    durationMs: c.result === null ? null : 0,
  });
}

export async function insertItems(
  tx: Tx,
  rows: readonly {
    exitCheckId: string;
    orderItemId: string;
    organisationId: string;
    flagged: boolean;
    flagReason: string | null;
  }[],
) {
  if (rows.length > 0) await tx.insert(exitCheckItems).values([...rows]);
}

const checkColumns = {
  id: exitChecks.id,
  organisationId: exitChecks.organisationId,
  branchId: exitChecks.branchId,
  orderId: exitChecks.orderId,
  receiptId: exitChecks.receiptId,
  checkerUserId: exitChecks.checkerUserId,
  decision: exitChecks.decision,
  result: exitChecks.result,
  randomCheck: exitChecks.randomCheck,
  flagReasons: exitChecks.flagReasons,
  expectedWeightGrams: exitChecks.expectedWeightGrams,
  actualWeightGrams: exitChecks.actualWeightGrams,
  notes: exitChecks.notes,
  startedAt: exitChecks.startedAt,
  completedAt: exitChecks.completedAt,
  durationMs: exitChecks.durationMs,
};
export type CheckRow = NonNullable<Awaited<ReturnType<typeof lockCheck>>>;

export async function lockCheck(tx: Tx, id: string) {
  const [row] = await tx
    .select(checkColumns)
    .from(exitChecks)
    .where(eq(exitChecks.id, id))
    .for('update');
  return row;
}

/** The open (flagged, unfinished) check of an order, if any: a re-scan resumes it (6.5). */
export async function openCheckOf(tx: Tx, orderId: string) {
  const [row] = await tx
    .select(checkColumns)
    .from(exitChecks)
    .where(and(eq(exitChecks.orderId, orderId), isNull(exitChecks.completedAt)))
    .for('update');
  return row;
}

export async function itemsOf(tx: Tx, checkId: string) {
  return tx
    .select({
      orderItemId: exitCheckItems.orderItemId,
      flagged: exitCheckItems.flagged,
      flagReason: exitCheckItems.flagReason,
      ticked: exitCheckItems.ticked,
    })
    .from(exitCheckItems)
    .where(eq(exitCheckItems.exitCheckId, checkId));
}

export async function recordWeight(
  tx: Tx,
  checkId: string,
  weight: { actual: number; deltaBps: number; within: boolean },
) {
  await tx
    .update(exitChecks)
    .set({
      actualWeightGrams: weight.actual,
      weightDeltaBps: weight.deltaBps,
      weightWithinTolerance: weight.within,
    })
    .where(eq(exitChecks.id, checkId));
}

/** EX-04: outside tolerance, every item becomes one to check. */
export async function flagAllItems(tx: Tx, checkId: string) {
  await tx
    .update(exitCheckItems)
    .set({ flagged: true, flagReason: sql`coalesce(${exitCheckItems.flagReason}, 'weight')` })
    .where(and(eq(exitCheckItems.exitCheckId, checkId), eq(exitCheckItems.flagged, false)));
}

export async function tickItems(
  tx: Tx,
  checkId: string,
  orderItemIds: readonly string[],
  now: Date,
) {
  if (orderItemIds.length === 0) return;
  await tx
    .update(exitCheckItems)
    .set({ ticked: true, tickedAt: now })
    .where(
      and(
        eq(exitCheckItems.exitCheckId, checkId),
        inArray(exitCheckItems.orderItemId, [...orderItemIds]),
      ),
    );
}

export async function completeCheck(
  tx: Tx,
  checkId: string,
  done: {
    result: 'match' | 'mismatch' | 'abandoned';
    mismatchReasons: string[];
    notes: string | null;
    completedAt: Date;
    durationMs: number;
  },
) {
  await tx
    .update(exitChecks)
    .set({
      result: done.result,
      mismatchReasons: done.mismatchReasons,
      notes: done.notes,
      completedAt: done.completedAt,
      durationMs: done.durationMs,
    })
    .where(and(eq(exitChecks.id, checkId), isNull(exitChecks.completedAt)));
}

/** exit.abandon_open_checks: open checks older than 30 minutes. */
export async function staleOpenChecks(tx: Tx, before: Date) {
  return tx
    .select({ id: exitChecks.id, branchId: exitChecks.branchId, startedAt: exitChecks.startedAt })
    .from(exitChecks)
    .where(and(isNull(exitChecks.completedAt), lt(exitChecks.startedAt, before)))
    .for('update', { skipLocked: true });
}

// ---- log and shift (EX-06, SD-05) --------------------------------------------------------------

export type LogRow = {
  id: string;
  branch_id: string;
  receipt_number: string | null;
  decision: string;
  result: string | null;
  random_check: boolean;
  flag_reasons: unknown;
  expected_weight_grams: number | null;
  actual_weight_grams: number | null;
  notes: string | null;
  checker_name: string;
  started_at: string;
  completed_at: string | null;
  duration_ms: number | null;
};

const LOG_SELECT = sql`
  SELECT c.id, c.branch_id, r.receipt_number, c.decision, c.result, c.random_check,
         c.flag_reasons, c.expected_weight_grams, c.actual_weight_grams, c.notes,
         u.name AS checker_name, c.started_at, c.completed_at, c.duration_ms
    FROM exit_checks c
    JOIN users u ON u.id = c.checker_user_id
    LEFT JOIN receipts r ON r.id = c.receipt_id`;

export async function checkView(tx: Tx, id: string) {
  const result = await tx.execute<LogRow>(sql`${LOG_SELECT} WHERE c.id = ${id}`);
  return result.rows[0];
}

export async function checkLog(
  tx: Tx,
  filter: {
    branchIds: readonly string[];
    from?: Date;
    to?: Date;
    result?: string;
    checkerId?: string;
    before?: { startedAt: Date; id: string };
    limit: number;
  },
) {
  const where = [sql`c.branch_id = ANY(${`{${filter.branchIds.join(',')}}`}::uuid[])`];
  if (filter.from) where.push(sql`c.started_at >= ${filter.from.toISOString()}::timestamptz`);
  if (filter.to) where.push(sql`c.started_at < ${filter.to.toISOString()}::timestamptz`);
  if (filter.result !== undefined) where.push(sql`c.result = ${filter.result}`);
  if (filter.checkerId !== undefined) where.push(sql`c.checker_user_id = ${filter.checkerId}`);
  if (filter.before)
    where.push(
      sql`(c.started_at, c.id) < (${filter.before.startedAt.toISOString()}::timestamptz, ${filter.before.id}::uuid)`,
    );
  const result = await tx.execute<LogRow>(
    sql`${LOG_SELECT} WHERE ${sql.join(where, sql` AND `)}
        ORDER BY c.started_at DESC, c.id DESC LIMIT ${filter.limit}`,
  );
  return result.rows;
}

export async function shiftStats(tx: Tx, checkerUserId: string, branchId: string, since: Date) {
  const result = await tx.execute<{
    checks: number;
    flagged: number;
    mismatches: number;
    invalid: number;
    clear: number;
    median_seconds: number | null;
  }>(sql`
    SELECT count(*)::int AS checks,
           count(*) FILTER (WHERE c.decision = 'flagged')::int AS flagged,
           count(*) FILTER (WHERE c.result = 'mismatch')::int AS mismatches,
           count(*) FILTER (WHERE c.decision = 'invalid')::int AS invalid,
           count(*) FILTER (WHERE c.decision = 'clear')::int AS clear,
           (percentile_cont(0.5) WITHIN GROUP (
              ORDER BY extract(epoch FROM c.completed_at - o.paid_at))
              FILTER (WHERE c.result IN ('clear','match','mismatch')))::int AS median_seconds
      FROM exit_checks c
      LEFT JOIN orders o ON o.id = c.order_id
     WHERE c.checker_user_id = ${checkerUserId} AND c.branch_id = ${branchId}
       AND c.started_at >= ${since.toISOString()}::timestamptz`);
  return result.rows[0];
}
