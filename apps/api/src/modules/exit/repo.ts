// Only this file touches the exit tables. For now: exit_plans, random_check_blocks, and reads of
// exit_checks (the checks themselves arrive in M3).
import { eq, sql } from 'drizzle-orm';

import { exitPlans, randomCheckBlocks } from '../../db/schema.ts';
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
