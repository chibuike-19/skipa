// Only this file touches the POS framework tables: pos_connections, pos_sync_runs and product files
// in pos_files (weights files belong to the catalogue module).
import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  organisations,
  posConnections,
  posFiles,
  posPostings,
  posSyncRuns,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

/** The till Skipa's sales are posted to in the store's POS (PO-03). */
export async function skipaTill(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({ tillId: posConnections.skipaTillId })
    .from(posConnections)
    .where(eq(posConnections.organisationId, organisationId));
  return row?.tillId ?? null;
}

/** Outbox row for the postings worker (M5); idempotent per source (CS-03). */
export async function insertPosting(
  tx: Tx,
  row: {
    organisationId: string;
    branchId: string;
    kind: 'sale' | 'refund' | 'chargeback';
    sourceId: string;
    idempotencyKey: string;
    payload: unknown;
    now: Date;
  },
) {
  const { now, ...values } = row;
  const created = await tx
    .insert(posPostings)
    .values({ ...values, status: 'pending', nextAttemptAt: now, createdAt: now, updatedAt: now })
    .onConflictDoNothing({ target: posPostings.idempotencyKey })
    .returning({ id: posPostings.id });
  return created[0]?.id ?? null;
}

// ---- postings worker (PO-03–05) -----------------------------------------------------------------

const postingColumns = {
  id: posPostings.id,
  organisationId: posPostings.organisationId,
  branchId: posPostings.branchId,
  kind: posPostings.kind,
  sourceId: posPostings.sourceId,
  idempotencyKey: posPostings.idempotencyKey,
  payload: posPostings.payload,
  status: posPostings.status,
  attempts: posPostings.attempts,
  nextAttemptAt: posPostings.nextAttemptAt,
  createdAt: posPostings.createdAt,
};
export type PostingRow = Awaited<ReturnType<typeof posting>> & object;

export async function posting(tx: Tx, id: string) {
  const [row] = await tx.select(postingColumns).from(posPostings).where(eq(posPostings.id, id));
  return row;
}

/**
 * Postings due now for API-mode organisations whose postings are not paused, oldest first, with
 * the organisation's connector. File-mode postings wait for the daily sales file instead.
 */
export async function duePostings(tx: Tx, now: Date, limit: number) {
  const result = await tx.execute<{
    id: string;
    organisation_id: string;
    kind: string;
    connector_key: string;
  }>(sql`
    SELECT p.id, p.organisation_id, p.kind, c.connector_key
      FROM pos_postings p
      JOIN pos_connections c ON c.organisation_id = p.organisation_id
     WHERE p.status IN ('pending', 'failed')
       AND p.next_attempt_at <= ${now.toISOString()}::timestamptz
       AND c.mode = 'api' AND c.status <> 'disabled'
       AND (c.postings_paused_until IS NULL
            OR c.postings_paused_until <= ${now.toISOString()}::timestamptz)
     ORDER BY p.next_attempt_at, p.id
     LIMIT ${limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    organisationId: r.organisation_id,
    kind: r.kind,
    connectorKey: r.connector_key,
  }));
}

/**
 * Take a due posting for one attempt: pushing `next_attempt_at` to the lease end means no other
 * worker picks it up while the POS is called (outside any transaction). Null if not due.
 */
export async function claimPosting(tx: Tx, id: string, now: Date, leaseUntil: Date) {
  const [row] = await tx
    .update(posPostings)
    .set({ nextAttemptAt: leaseUntil, updatedAt: now })
    .where(
      and(
        eq(posPostings.id, id),
        inArray(posPostings.status, ['pending', 'failed']),
        sql`${posPostings.nextAttemptAt} <= ${now.toISOString()}::timestamptz`,
      ),
    )
    .returning(postingColumns);
  return row;
}

export async function postingSucceeded(tx: Tx, id: string, posReference: string, now: Date) {
  await tx
    .update(posPostings)
    .set({
      status: 'posted',
      attempts: sql`${posPostings.attempts} + 1`,
      posReference,
      postedAt: now,
      nextAttemptAt: null,
      updatedAt: now,
    })
    .where(eq(posPostings.id, id));
}

/** Returns the attempts made so far, this one included. */
export async function postingFailed(
  tx: Tx,
  id: string,
  failure: {
    status: 'failed' | 'dead';
    code: string;
    detail: string;
    nextAttemptAt: Date | null;
    now: Date;
  },
) {
  const [row] = await tx
    .update(posPostings)
    .set({
      status: failure.status,
      attempts: sql`${posPostings.attempts} + 1`,
      lastErrorCode: failure.code,
      lastError: failure.detail,
      nextAttemptAt: failure.nextAttemptAt,
      updatedAt: failure.now,
    })
    .where(eq(posPostings.id, id))
    .returning({ attempts: posPostings.attempts });
  return row?.attempts ?? 0;
}

/**
 * The circuit breaker (PO-05): a success closes it; a failure that the POS may recover from counts,
 * and the 5th in a row pauses the organisation's postings. Returns the pause end if this paused it.
 */
export async function recordPostingResult(
  tx: Tx,
  organisationId: string,
  outcome: { ok: true } | { ok: false; threshold: number; pauseUntil: Date },
) {
  if (outcome.ok) {
    await tx
      .update(posConnections)
      .set({ postingFailures: 0, postingsPausedUntil: null })
      .where(eq(posConnections.organisationId, organisationId));
    return null;
  }
  const [row] = await tx
    .update(posConnections)
    .set({
      postingFailures: sql`CASE WHEN ${posConnections.postingFailures} + 1 >= ${outcome.threshold}
                                THEN 0 ELSE ${posConnections.postingFailures} + 1 END`,
      postingsPausedUntil: sql`CASE WHEN ${posConnections.postingFailures} + 1 >= ${outcome.threshold}
                                    THEN ${outcome.pauseUntil.toISOString()}::timestamptz
                                    ELSE ${posConnections.postingsPausedUntil} END`,
    })
    .where(eq(posConnections.organisationId, organisationId))
    .returning({ pausedUntil: posConnections.postingsPausedUntil });
  const until = row?.pausedUntil ?? null;
  return until !== null && until.getTime() === outcome.pauseUntil.getTime() ? until : null;
}

/** Postings not yet in the POS, and of those, how many have failed at least `stuckAfter` times. */
export async function postingBacklog(tx: Tx, organisationId: string, stuckAfter: number) {
  const [row] = await tx
    .select({
      pending: sql<number>`count(*)::int`,
      stuck: sql<number>`(count(*) FILTER (WHERE ${posPostings.attempts} >= ${stuckAfter}))::int`,
    })
    .from(posPostings)
    .where(
      and(
        eq(posPostings.organisationId, organisationId),
        inArray(posPostings.status, ['pending', 'failed']),
      ),
    );
  return { pending: row?.pending ?? 0, stuck: row?.stuck ?? 0 };
}

export async function connection(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({
      organisationId: organisations.id,
      orgMode: organisations.posMode,
      orgConnector: organisations.posConnectorKey,
      connectorKey: posConnections.connectorKey,
      mode: posConnections.mode,
      configEnc: posConnections.configEnc,
      status: posConnections.status,
      lastSyncAt: posConnections.lastSyncAt,
      lastSuccessAt: posConnections.lastSuccessAt,
      postingsPausedUntil: posConnections.postingsPausedUntil,
    })
    .from(organisations)
    .leftJoin(posConnections, eq(posConnections.organisationId, organisations.id))
    .where(eq(organisations.id, organisationId));
  return row;
}

/** Organisations whose POS is pulled on a schedule (API mode, not switched off). */
export async function pullableOrganisations(tx: Tx) {
  const rows = await tx
    .select({ organisationId: posConnections.organisationId })
    .from(posConnections)
    .innerJoin(organisations, eq(organisations.id, posConnections.organisationId))
    .where(
      and(
        eq(posConnections.mode, 'api'),
        inArray(posConnections.status, ['testing', 'live', 'failing']),
        inArray(organisations.status, ['onboarding', 'pilot', 'live']),
      ),
    );
  return rows.map((r) => r.organisationId);
}

export async function insertSyncRun(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    branchId: string | null;
    kind: 'catalogue_pull' | 'catalogue_push' | 'file_import';
    startedAt: Date;
  },
) {
  await tx.insert(posSyncRuns).values({ ...row, status: 'running' });
}

export async function finishSyncRun(
  tx: Tx,
  id: string,
  result: {
    status: 'succeeded' | 'failed';
    productsSeen: number;
    productsChanged: number;
    errorCode: string | null;
    errorDetail: string | null;
    finishedAt: Date;
  },
) {
  await tx.update(posSyncRuns).set(result).where(eq(posSyncRuns.id, id));
}

/**
 * After a pull: record when it ran and, on success, when it last worked. A live connection that
 * fails is marked failing, and goes back to live on the next success (PO-09).
 */
export async function recordConnectionResult(
  tx: Tx,
  organisationId: string,
  ok: boolean,
  now: Date,
) {
  const at = sql`${now.toISOString()}::timestamptz`;
  await tx
    .update(posConnections)
    .set(
      ok
        ? {
            lastSyncAt: at,
            lastSuccessAt: at,
            status: sql`CASE WHEN ${posConnections.status} = 'failing' THEN 'live' ELSE ${posConnections.status} END`,
          }
        : {
            lastSyncAt: at,
            status: sql`CASE WHEN ${posConnections.status} = 'live' THEN 'failing' ELSE ${posConnections.status} END`,
          },
    )
    .where(eq(posConnections.organisationId, organisationId));
}

export async function failedRunsSince(tx: Tx, organisationId: string, since: Date) {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(posSyncRuns)
    .where(
      and(
        eq(posSyncRuns.organisationId, organisationId),
        eq(posSyncRuns.status, 'failed'),
        gte(posSyncRuns.startedAt, since),
      ),
    );
  return row?.n ?? 0;
}

// ---- product files ------------------------------------------------------------------------------

const fileColumns = {
  id: posFiles.id,
  organisationId: posFiles.organisationId,
  branchId: posFiles.branchId,
  kind: posFiles.kind,
  direction: posFiles.direction,
  businessDate: posFiles.businessDate,
  status: posFiles.status,
  rowCount: posFiles.rowCount,
  storageKey: posFiles.storageKey,
  errorDetail: posFiles.errorDetail,
  createdAt: posFiles.createdAt,
};
export type PosFileRow = Awaited<ReturnType<typeof lockFile>> & object;

export async function fileBySha(tx: Tx, organisationId: string, sha256: Buffer) {
  const [row] = await tx
    .select(fileColumns)
    .from(posFiles)
    .where(and(eq(posFiles.organisationId, organisationId), eq(posFiles.sha256, sha256)));
  return row;
}

export async function insertProductFile(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    branchId: string | null;
    storageKey: string;
    sha256: Buffer;
    rowCount: number;
    createdBy: string;
  },
) {
  const [inserted] = await tx
    .insert(posFiles)
    .values({ ...row, kind: 'products', direction: 'inbound', status: 'received' })
    .returning(fileColumns);
  if (!inserted) throw new Error('pos file insert returned no row');
  return inserted;
}

export async function lockFile(tx: Tx, id: string) {
  const [row] = await tx
    .select(fileColumns)
    .from(posFiles)
    .where(eq(posFiles.id, id))
    .for('update');
  return row;
}

export async function finishFile(
  tx: Tx,
  id: string,
  status: 'processed' | 'rejected',
  errorDetail: string | null,
) {
  await tx.update(posFiles).set({ status, errorDetail }).where(eq(posFiles.id, id));
}

/** Newest first; files for one branch show only to staff of that branch. */
export async function listFiles(
  tx: Tx,
  organisationId: string,
  branchIds: readonly string[] | null,
) {
  const scope =
    branchIds === null
      ? undefined
      : or(isNull(posFiles.branchId), inArray(posFiles.branchId, [...branchIds]));
  return tx
    .select(fileColumns)
    .from(posFiles)
    .where(and(eq(posFiles.organisationId, organisationId), scope))
    .orderBy(desc(posFiles.createdAt))
    .limit(100);
}

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string;
    branchId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
    ipHash: Buffer | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ...row });
}
