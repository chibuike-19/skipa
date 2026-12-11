// Only this file touches the exit tables: exit_plans, random_check_blocks, exit_checks,
// exit_check_items. Check logs and shift summaries also read the checker's name (users) and the
// order's paid time, read-only.
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  checkerSignals,
  exitCheckItems,
  exitChecks,
  exitDevices,
  exitPlans,
  randomCheckBlocks,
} from '../../db/schema.ts';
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
  mismatchResolvedAt: exitChecks.mismatchResolvedAt,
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

export async function checkById(tx: Tx, id: string) {
  const [row] = await tx.select(checkColumns).from(exitChecks).where(eq(exitChecks.id, id));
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
  checker_user_id: string;
  paid_at: string | null;
  started_at: string;
  completed_at: string | null;
  duration_ms: number | null;
  mismatch_resolved_at: string | null;
  mismatch_resolved_by_name: string | null;
  mismatch_resolution: string | null;
};

const LOG_SELECT = sql`
  SELECT c.id, c.branch_id, r.receipt_number, c.decision, c.result, c.random_check,
         c.flag_reasons, c.expected_weight_grams, c.actual_weight_grams, c.notes,
         u.name AS checker_name, c.checker_user_id, o.paid_at, c.started_at, c.completed_at,
         c.duration_ms, c.mismatch_resolved_at, ru.name AS mismatch_resolved_by_name,
         c.mismatch_resolution
    FROM exit_checks c
    JOIN users u ON u.id = c.checker_user_id
    LEFT JOIN users ru ON ru.id = c.mismatch_resolved_by
    LEFT JOIN receipts r ON r.id = c.receipt_id
    LEFT JOIN orders o ON o.id = c.order_id`;

export async function checkView(tx: Tx, id: string) {
  const result = await tx.execute<LogRow>(sql`${LOG_SELECT} WHERE c.id = ${id}`);
  return result.rows[0];
}

/** Every check of an order, oldest first (chargeback evidence: who checked, when, result). */
export async function checksOfOrder(tx: Tx, orderId: string) {
  const result = await tx.execute<LogRow>(
    sql`${LOG_SELECT} WHERE c.order_id = ${orderId} ORDER BY c.started_at, c.id`,
  );
  return result.rows;
}

export async function checkLog(
  tx: Tx,
  filter: {
    branchIds: readonly string[];
    from?: Date;
    to?: Date;
    result?: string;
    checkerId?: string;
    q?: string;
    before?: { startedAt: Date; id: string };
    limit: number;
  },
) {
  const where = [sql`c.branch_id = ANY(${`{${filter.branchIds.join(',')}}`}::uuid[])`];
  if (filter.from) where.push(sql`c.started_at >= ${filter.from.toISOString()}::timestamptz`);
  if (filter.to) where.push(sql`c.started_at < ${filter.to.toISOString()}::timestamptz`);
  if (filter.result === 'open') where.push(sql`c.result IS NULL`);
  else if (filter.result !== undefined) where.push(sql`c.result = ${filter.result}`);
  const q = filter.q?.trim() ?? '';
  if (q !== '') {
    const pattern = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    where.push(sql`(r.receipt_number ILIKE ${pattern} OR u.name ILIKE ${pattern})`);
  }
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

export type LogFiguresRow = {
  /** Null on the total row. */
  checker_id: string | null;
  checker_name: string | null;
  checks: number;
  flagged: number;
  clear: number;
  match: number;
  mismatch: number;
  invalid: number;
  abandoned: number;
  open: number;
  flagged_matches: number;
  flagged_mismatches: number;
  median_flagged_ms: number | null;
  median_to_check_seconds: number | null;
};

/** The exit log's figures over a period: the total row first, then one row per checker by name. */
export async function logFigures(
  tx: Tx,
  filter: { branchIds: readonly string[]; from?: Date; to?: Date },
) {
  const where = [sql`c.branch_id = ANY(${`{${filter.branchIds.join(',')}}`}::uuid[])`];
  if (filter.from) where.push(sql`c.started_at >= ${filter.from.toISOString()}::timestamptz`);
  if (filter.to) where.push(sql`c.started_at < ${filter.to.toISOString()}::timestamptz`);
  const result = await tx.execute<LogFiguresRow>(sql`
    SELECT c.checker_user_id AS checker_id, u.name AS checker_name,
           count(c.id)::int AS checks,
           (count(*) FILTER (WHERE c.decision = 'flagged'))::int AS flagged,
           (count(*) FILTER (WHERE c.result = 'clear'))::int AS clear,
           (count(*) FILTER (WHERE c.result = 'match'))::int AS match,
           (count(*) FILTER (WHERE c.result = 'mismatch'))::int AS mismatch,
           (count(*) FILTER (WHERE c.result = 'invalid'))::int AS invalid,
           (count(*) FILTER (WHERE c.result = 'abandoned'))::int AS abandoned,
           (count(*) FILTER (WHERE c.id IS NOT NULL AND c.result IS NULL))::int AS open,
           (count(*) FILTER (WHERE c.decision = 'flagged' AND c.result = 'match'))::int
             AS flagged_matches,
           (count(*) FILTER (WHERE c.decision = 'flagged' AND c.result = 'mismatch'))::int
             AS flagged_mismatches,
           (percentile_cont(0.5) WITHIN GROUP (ORDER BY c.duration_ms)
              FILTER (WHERE c.decision = 'flagged'))::float8 AS median_flagged_ms,
           (percentile_cont(0.5) WITHIN GROUP (
              ORDER BY greatest(0, extract(epoch FROM c.started_at - o.paid_at)))
              FILTER (WHERE o.paid_at IS NOT NULL))::float8 AS median_to_check_seconds
      FROM exit_checks c
      JOIN users u ON u.id = c.checker_user_id
      LEFT JOIN orders o ON o.id = c.order_id
     WHERE ${sql.join(where, sql` AND `)}
     GROUP BY GROUPING SETS ((), (c.checker_user_id, u.name))
     ORDER BY grouping(c.checker_user_id) DESC, u.name, c.checker_user_id`);
  return result.rows;
}

/** A checker's quickest finished flagged checks in the period. */
export async function fastestFlagged(
  tx: Tx,
  filter: {
    branchIds: readonly string[];
    from?: Date;
    to?: Date;
    checkerId: string;
    limit: number;
  },
) {
  const where = [
    sql`c.branch_id = ANY(${`{${filter.branchIds.join(',')}}`}::uuid[])`,
    sql`c.checker_user_id = ${filter.checkerId}`,
    sql`c.decision = 'flagged'`,
    sql`c.duration_ms IS NOT NULL`,
  ];
  if (filter.from) where.push(sql`c.started_at >= ${filter.from.toISOString()}::timestamptz`);
  if (filter.to) where.push(sql`c.started_at < ${filter.to.toISOString()}::timestamptz`);
  const result = await tx.execute<LogRow>(
    sql`${LOG_SELECT} WHERE ${sql.join(where, sql` AND `)}
        ORDER BY c.duration_ms, c.id LIMIT ${filter.limit}`,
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

// ---- exit devices (NF-26, EX-10) ---------------------------------------------------------------

const deviceColumns = {
  id: exitDevices.id,
  organisationId: exitDevices.organisationId,
  branchId: exitDevices.branchId,
  deviceId: exitDevices.deviceId,
  label: exitDevices.label,
  status: exitDevices.status,
  lastHeartbeatAt: exitDevices.lastHeartbeatAt,
  offlineSince: exitDevices.offlineSince,
  offlineAlertedAt: exitDevices.offlineAlertedAt,
};
export type DeviceRow = NonNullable<Awaited<ReturnType<typeof lockDevice>>>;

export async function lockDevice(tx: Tx, id: string) {
  const [row] = await tx
    .select(deviceColumns)
    .from(exitDevices)
    .where(eq(exitDevices.id, id))
    .for('update');
  return row;
}

/** An exit phone not registered at sign-in is registered by its first heartbeat. */
/** The name a new exit phone gets when nobody named it: "Exit phone 3" for the branch's third. */
export async function nextDeviceLabel(tx: Tx, branchId: string): Promise<string> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(exitDevices)
    .where(eq(exitDevices.branchId, branchId));
  return `Exit phone ${String((row?.n ?? 0) + 1)}`;
}

/**
 * The exit phone behind a device token, locked; registered on its first heartbeat with the next
 * free "Exit phone N" name at its branch (an unnamed phone, so the alert email can say which one).
 */
export async function ensureDevice(
  tx: Tx,
  row: { organisationId: string; branchId: string; deviceId: string },
) {
  const existing = async () => {
    const [found] = await tx
      .select(deviceColumns)
      .from(exitDevices)
      .where(eq(exitDevices.deviceId, row.deviceId))
      .for('update');
    return found;
  };
  const found = await existing();
  if (found && found.organisationId === row.organisationId && found.branchId === row.branchId)
    return found;
  const label = found ? found.label : await nextDeviceLabel(tx, row.branchId);
  await tx
    .insert(exitDevices)
    .values({ ...row, label })
    .onConflictDoUpdate({
      target: exitDevices.deviceId,
      set: { organisationId: row.organisationId, branchId: row.branchId },
    });
  return existing();
}

export async function heartbeat(tx: Tx, id: string, now: Date) {
  await tx
    .update(exitDevices)
    .set({ status: 'online', lastHeartbeatAt: now, offlineSince: null, offlineAlertedAt: null })
    .where(eq(exitDevices.id, id));
}

/** Online phones silent since `before` (45 s): offline from their last heartbeat. */
export async function markQuietOffline(tx: Tx, before: Date) {
  return tx
    .update(exitDevices)
    .set({ status: 'offline', offlineSince: exitDevices.lastHeartbeatAt })
    .where(and(eq(exitDevices.status, 'online'), lt(exitDevices.lastHeartbeatAt, before)))
    .returning(deviceColumns);
}

/** Offline phones silent since `before` (60 s) and not yet alerted. */
export async function offlineToAlert(tx: Tx, before: Date) {
  return tx
    .select(deviceColumns)
    .from(exitDevices)
    .where(
      and(
        eq(exitDevices.status, 'offline'),
        isNull(exitDevices.offlineAlertedAt),
        lt(exitDevices.lastHeartbeatAt, before),
      ),
    )
    .for('update', { skipLocked: true });
}

export async function markAlerted(tx: Tx, id: string, now: Date) {
  await tx.update(exitDevices).set({ offlineAlertedAt: now }).where(eq(exitDevices.id, id));
}

/** The monitor's tick runs in one worker at a time. */
export async function tryMonitorLock(tx: Tx): Promise<boolean> {
  const result = await tx.execute<{ locked: boolean }>(
    sql`SELECT pg_try_advisory_xact_lock(hashtext('exit.heartbeat_monitor')) AS locked`,
  );
  return result.rows[0]?.locked === true;
}

// ---- checker signals (EX-08, Q22) --------------------------------------------------------------

export type CheckerStats = {
  user_id: string;
  organisation_id: string;
  branch_id: string;
  flagged: number;
  mismatches: number;
  branch_flagged: number;
  branch_mismatches: number;
  median_flagged_ms: number | null;
  large_baskets: number;
  large_not_weighed: number;
};

/** Per checker and branch, over completed flagged checks in the window. */
export async function checkerStats(tx: Tx, from: Date, to: Date) {
  const result = await tx.execute<CheckerStats>(sql`
    WITH flagged AS (
      SELECT c.checker_user_id, c.organisation_id, c.branch_id, c.result, c.duration_ms,
             c.actual_weight_grams,
             (c.flag_reasons ? 'item_count' OR c.flag_reasons ? 'basket_value') AS large
        FROM exit_checks c
       WHERE c.decision = 'flagged' AND c.result IN ('match', 'mismatch')
         AND c.completed_at >= ${from.toISOString()}::timestamptz
         AND c.completed_at < ${to.toISOString()}::timestamptz),
    branch AS (
      SELECT branch_id, count(*)::int AS flagged,
             count(*) FILTER (WHERE result = 'mismatch')::int AS mismatches
        FROM flagged GROUP BY branch_id)
    SELECT f.checker_user_id AS user_id, f.organisation_id, f.branch_id,
           count(*)::int AS flagged,
           count(*) FILTER (WHERE f.result = 'mismatch')::int AS mismatches,
           b.flagged AS branch_flagged, b.mismatches AS branch_mismatches,
           (percentile_cont(0.5) WITHIN GROUP (ORDER BY f.duration_ms))::int AS median_flagged_ms,
           count(*) FILTER (WHERE f.large)::int AS large_baskets,
           count(*) FILTER (WHERE f.large AND f.actual_weight_grams IS NULL)::int
             AS large_not_weighed
      FROM flagged f JOIN branch b ON b.branch_id = f.branch_id
     GROUP BY f.checker_user_id, f.organisation_id, f.branch_id, b.flagged, b.mismatches`);
  return result.rows;
}

export async function insertSignal(
  tx: Tx,
  row: {
    organisationId: string;
    branchId: string;
    userId: string;
    signal: 'low_mismatch_rate' | 'fast_flagged_checks' | 'large_basket_not_weighed';
    windowStart: Date;
    windowEnd: Date;
    metrics: Record<string, number>;
  },
) {
  const inserted = await tx
    .insert(checkerSignals)
    .values(row)
    .onConflictDoNothing()
    .returning({ id: checkerSignals.id });
  return inserted.length === 1;
}

/** The latest signals for a branch (one window per checker and signal). */
export async function signalsOf(tx: Tx, branchIds: readonly string[], since: Date) {
  const result = await tx.execute<{
    user_id: string;
    name: string;
    signal: 'low_mismatch_rate' | 'fast_flagged_checks' | 'large_basket_not_weighed';
    metrics: Record<string, unknown>;
    window_end: string;
  }>(sql`
    SELECT DISTINCT ON (s.user_id, s.signal) s.user_id, u.name, s.signal, s.metrics, s.window_end
      FROM checker_signals s JOIN users u ON u.id = s.user_id
     WHERE s.branch_id = ANY(${`{${branchIds.join(',')}}`}::uuid[])
       AND s.window_end >= ${since.toISOString()}::timestamptz
     ORDER BY s.user_id, s.signal, s.window_end DESC`);
  return result.rows;
}

/** A manager marks a mismatch resolved (resolveExitMismatch); only an unresolved mismatch. */
export async function resolveMismatch(
  tx: Tx,
  id: string,
  by: { userId: string; note: string; now: Date },
) {
  const rows = await tx
    .update(exitChecks)
    .set({ mismatchResolvedAt: by.now, mismatchResolvedBy: by.userId, mismatchResolution: by.note })
    .where(
      and(
        eq(exitChecks.id, id),
        eq(exitChecks.result, 'mismatch'),
        isNull(exitChecks.mismatchResolvedAt),
      ),
    )
    .returning({ id: exitChecks.id });
  return rows.length === 1;
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string;
    branchId: string;
    action: string;
    targetType: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ...row });
}

/** A checker is signed in on this exit phone: an exit session not revoked and not expired. */
export async function hasSignedInChecker(tx: Tx, exitDeviceId: string, now: Date) {
  const result = await tx.execute<{ yes: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM sessions s JOIN exit_devices d ON d.id = ${exitDeviceId}
       WHERE (s.exit_device_id = d.id OR s.device_id = d.device_id)
         AND s.surface = 'exit' AND s.revoked_at IS NULL
         AND s.absolute_expires_at > ${now.toISOString()}::timestamptz
         AND s.last_seen_at + make_interval(secs => s.idle_timeout_seconds)
             > ${now.toISOString()}::timestamptz
    ) AS yes`);
  return result.rows[0]?.yes === true;
}

/** Open EXIT-004 (exit phone offline) alerts, with their branch. */
export async function openOfflineAlerts(tx: Tx) {
  const result = await tx.execute<{ dedupe_key: string; branch_id: string }>(sql`
    SELECT dedupe_key, branch_id FROM alerts
     WHERE code = 'EXIT-004' AND status <> 'resolved' AND branch_id IS NOT NULL`);
  return result.rows;
}
