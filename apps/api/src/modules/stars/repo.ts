// Only this file touches star_ledger and star_rules. (Guest claims read orders and exit checks to
// find the device's visits; summaries join organisations for names: read only.)
import type { StarReason } from '@skipa/domain/stars';
import { desc, eq, sql } from 'drizzle-orm';

import { auditLogInAudit, starLedger, starRules } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

const rulesColumns = {
  version: starRules.version,
  rules: starRules.rules,
  effectiveFrom: starRules.effectiveFrom,
};

export async function rulesAt(tx: Tx, at: Date) {
  const [row] = await tx
    .select(rulesColumns)
    .from(starRules)
    .where(sql`${starRules.effectiveFrom} <= ${at.toISOString()}::timestamptz`)
    .orderBy(desc(starRules.version))
    .limit(1);
  return row;
}

/** The newest version, locked so two saves cannot take the same number. */
export async function lockLatestRules(tx: Tx) {
  await tx.execute(sql`LOCK TABLE star_rules IN SHARE ROW EXCLUSIVE MODE`);
  const [row] = await tx
    .select(rulesColumns)
    .from(starRules)
    .orderBy(desc(starRules.version))
    .limit(1);
  return row;
}

export async function insertRules(
  tx: Tx,
  row: { version: number; rules: unknown; effectiveFrom: Date; createdBy: string; now: Date },
) {
  await tx.insert(starRules).values({
    version: row.version,
    rules: row.rules,
    effectiveFrom: row.effectiveFrom,
    createdBy: row.createdBy,
    createdAt: row.now,
  });
}

/** ST-03: stars a shopper already earned at a store on a WAT day (visits and guest claims). */
export async function earnedOnDay(tx: Tx, shopperId: string, organisationId: string, day: string) {
  const result = await tx.execute<{ earned: string }>(sql`
    SELECT coalesce(sum(delta), 0) AS earned FROM star_ledger
     WHERE shopper_id = ${shopperId} AND organisation_id = ${organisationId}
       AND award_date_wat = ${day}::date AND reason IN ('visit', 'guest_claim')`);
  return Number(result.rows[0]?.earned ?? 0);
}

/** Append-only; once per order and reason (`star_once_per_order_reason`). False if it existed. */
export async function insertEntry(
  tx: Tx,
  row: {
    shopperId: string;
    organisationId: string;
    orderId: string | null;
    delta: number;
    reason: StarReason;
    ruleVersion: number;
    awardDateWat: string;
    now: Date;
  },
) {
  const { now, ...values } = row;
  const created = await tx
    .insert(starLedger)
    .values({ ...values, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: starLedger.id });
  return created.length === 1;
}

/** What an order's stars add up to now, and whose they are. */
export async function netForOrder(tx: Tx, orderId: string) {
  const result = await tx.execute<{
    shopper_id: string;
    organisation_id: string;
    net: string;
    rule_version: number;
  }>(sql`
    SELECT shopper_id, organisation_id, sum(delta) AS net, max(rule_version) AS rule_version
      FROM star_ledger WHERE order_id = ${orderId}
     GROUP BY shopper_id, organisation_id`);
  return result.rows.map((r) => ({
    shopperId: r.shopper_id,
    organisationId: r.organisation_id,
    net: Number(r.net),
    ruleVersion: r.rule_version,
  }));
}

/**
 * ST-07: this device's guest visits since `since` that walked out clear or matched and have no
 * stars yet, oldest first.
 */
export async function guestVisits(tx: Tx, deviceId: string, since: Date) {
  const result = await tx.execute<{
    id: string;
    organisation_id: string;
    exited_at: Date | string;
  }>(sql`
    SELECT o.id, o.organisation_id, o.exited_at FROM orders o
     WHERE o.device_id = ${deviceId} AND o.shopper_id IS NULL AND o.status = 'exited'
       AND o.exited_at >= ${since.toISOString()}::timestamptz
       AND EXISTS (SELECT 1 FROM exit_checks c
                    WHERE c.order_id = o.id AND c.result IN ('clear', 'match'))
       AND NOT EXISTS (SELECT 1 FROM star_ledger l WHERE l.order_id = o.id)
     ORDER BY o.exited_at, o.id`);
  return result.rows.map((r) => ({
    orderId: r.id,
    organisationId: r.organisation_id,
    exitedAt: new Date(r.exited_at),
  }));
}

export async function total(tx: Tx, shopperId: string) {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${starLedger.delta}), 0)` })
    .from(starLedger)
    .where(eq(starLedger.shopperId, shopperId));
  return Number(row?.total ?? 0);
}

export async function byStore(tx: Tx, shopperId: string) {
  const result = await tx.execute<{
    organisation_id: string;
    store_name: string;
    stars: string;
  }>(sql`
    SELECT l.organisation_id, og.name AS store_name, sum(l.delta) AS stars
      FROM star_ledger l JOIN organisations og ON og.id = l.organisation_id
     WHERE l.shopper_id = ${shopperId}
     GROUP BY l.organisation_id, og.name
    HAVING sum(l.delta) <> 0
     ORDER BY sum(l.delta) DESC, og.name`);
  return result.rows.map((r) => ({
    organisationId: r.organisation_id,
    storeName: r.store_name,
    stars: Number(r.stars),
  }));
}

export async function recent(tx: Tx, shopperId: string, limit: number) {
  const result = await tx.execute<{
    delta: number;
    reason: string;
    store_name: string;
    created_at: Date | string;
  }>(sql`
    SELECT l.delta, l.reason, og.name AS store_name, l.created_at
      FROM star_ledger l JOIN organisations og ON og.id = l.organisation_id
     WHERE l.shopper_id = ${shopperId}
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT ${limit}`);
  return result.rows.map((r) => ({
    delta: r.delta,
    reason: r.reason,
    storeName: r.store_name,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    before: unknown;
    after: unknown;
    requestId: string | null;
  },
) {
  await tx.insert(auditLogInAudit).values({
    actorType: 'user',
    ipHash: null,
    organisationId: null,
    branchId: null,
    action: 'loyalty.rules',
    targetType: 'star_rules',
    targetId: null,
    reason: null,
    ...row,
  });
}
