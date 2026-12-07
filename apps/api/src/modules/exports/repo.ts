// Only this file touches the exports table. The datasets read other modules' tables (never write
// them) and carry no personal data: shoppers appear by a reference, staff by name (SD-05, SA-07).
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';

import { auditLogInAudit, exports as exportsTable } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type ExportRow = typeof exportsTable.$inferSelect & {
  requesterOrganisationId: string | null;
};

export async function insertExport(
  tx: Tx,
  row: {
    organisationId: string | null;
    requestedBy: string;
    dataset: string;
    filters: unknown;
    format: 'csv' | 'xlsx';
    now: Date;
  },
) {
  const { now, ...values } = row;
  const [created] = await tx
    .insert(exportsTable)
    .values({ ...values, status: 'queued', createdAt: now })
    .returning();
  if (!created) throw new Error('export insert returned no row');
  return created;
}

export async function exportById(tx: Tx, id: string) {
  const result = await tx.execute<{ requester_org: string | null }>(sql`
    SELECT u.organisation_id AS requester_org FROM exports e JOIN users u ON u.id = e.requested_by
     WHERE e.id = ${id}`);
  const [row] = await tx.select().from(exportsTable).where(eq(exportsTable.id, id));
  return row
    ? { ...row, requesterOrganisationId: result.rows[0]?.requester_org ?? null }
    : undefined;
}

export async function claimExport(tx: Tx, id: string) {
  const [row] = await tx
    .update(exportsTable)
    .set({ status: 'running' })
    .where(and(eq(exportsTable.id, id), eq(exportsTable.status, 'queued')))
    .returning();
  return row;
}

export async function finishExport(
  tx: Tx,
  id: string,
  outcome:
    | { status: 'ready'; storageKey: string; rowCount: number; now: Date; expiresAt: Date }
    | { status: 'failed'; now: Date },
) {
  await tx
    .update(exportsTable)
    .set(
      outcome.status === 'ready'
        ? {
            status: 'ready',
            storageKey: outcome.storageKey,
            rowCount: outcome.rowCount,
            completedAt: outcome.now,
            expiresAt: outcome.expiresAt,
          }
        : { status: 'failed', completedAt: outcome.now },
    )
    .where(eq(exportsTable.id, id));
}

// ---- datasets ---------------------------------------------------------------------------------

export interface Scope {
  organisationId: string | null;
  branchIds: readonly string[] | null;
  from: Date | null;
  to: Date | null;
}

export interface Dataset {
  columns: readonly string[];
  rows: (string | number)[][];
}

const ts = (d: Date | null) => sql`${d?.toISOString() ?? null}::timestamptz`;

function where(s: Scope, cols: { org: string; branch: string | null; time: string }): SQL {
  const org = sql.raw(cols.org);
  const time = sql.raw(cols.time);
  return sql`(${s.organisationId}::uuid IS NULL OR ${org} = ${s.organisationId}::uuid)
    AND ${
      s.branchIds === null || cols.branch === null
        ? sql`true`
        : sql`${sql.raw(cols.branch)} = ANY(${`{${s.branchIds.join(',')}}`}::uuid[])`
    }
    AND (${ts(s.from)} IS NULL OR ${time} >= ${ts(s.from)})
    AND (${ts(s.to)} IS NULL OR ${time} < ${ts(s.to)})`;
}

const WAT = (column: string) =>
  sql.raw(`to_char(${column} AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD HH24:MI:SS')`);
const NAIRA = (column: string) => sql.raw(`to_char(${column} / 100.0, 'FM9999999990.00')`);

async function rows(tx: Tx, query: SQL, limit: number): Promise<(string | number)[][]> {
  const result = await tx.execute<Record<string, string | number | null>>(
    sql`${query} LIMIT ${limit}`,
  );
  return result.rows.map((r) => Object.values(r).map((v) => v ?? ''));
}

type Builder = (tx: Tx, s: Scope, limit: number) => Promise<Dataset>;

export const DATASETS: Record<string, Builder> = {
  receipts: async (tx, s, limit) => ({
    columns: [
      'receipt_number',
      'store',
      'branch',
      'issued_at_wat',
      'status',
      'items',
      'total_naira',
      'channel',
      'payment_reference',
      'exit_flagged',
    ],
    rows: await rows(
      tx,
      sql`SELECT r.receipt_number, og.name, b.name, ${WAT('r.issued_at')}, o.status, o.item_count,
                 ${NAIRA('o.total_kobo')}, coalesce(a.channel_paid, a.channel_requested, ''),
                 coalesce(a.reference, ''), CASE WHEN p.flagged THEN 'yes' ELSE 'no' END
            FROM receipts r JOIN orders o ON o.id = r.order_id
            JOIN branches b ON b.id = r.branch_id JOIN organisations og ON og.id = r.organisation_id
            LEFT JOIN payment_attempts a ON a.order_id = o.id AND a.status = 'success'
            LEFT JOIN exit_plans p ON p.order_id = o.id
           WHERE ${where(s, { org: 'r.organisation_id', branch: 'r.branch_id', time: 'r.issued_at' })}
           ORDER BY r.issued_at, r.id`,
      limit,
    ),
  }),
  exit_checks: async (tx, s, limit) => ({
    columns: [
      'completed_at_wat',
      'branch',
      'receipt_number',
      'decision',
      'result',
      'random_check',
      'checker',
      'duration_s',
    ],
    rows: await rows(
      tx,
      sql`SELECT ${WAT('c.completed_at')}, b.name, coalesce(r.receipt_number, ''), c.decision,
                 coalesce(c.result, ''), CASE WHEN c.random_check THEN 'yes' ELSE 'no' END,
                 coalesce(u.name, ''), coalesce(round(c.duration_ms / 1000.0)::int, 0)
            FROM exit_checks c JOIN branches b ON b.id = c.branch_id
            LEFT JOIN receipts r ON r.id = c.receipt_id LEFT JOIN users u ON u.id = c.checker_user_id
           WHERE ${where(s, { org: 'c.organisation_id', branch: 'c.branch_id', time: 'c.completed_at' })}
           ORDER BY c.completed_at, c.id`,
      limit,
    ),
  }),
  refunds: async (tx, s, limit) => ({
    columns: [
      'requested_at_wat',
      'branch',
      'receipt_number',
      'reason',
      'amount_naira',
      'status',
      'method',
      'paid_at_wat',
      'liability',
    ],
    rows: await rows(
      tx,
      sql`SELECT ${WAT('f.created_at')}, b.name, coalesce(r.receipt_number, ''), f.reason,
                 ${NAIRA('f.amount_kobo')}, f.status, coalesce(f.payment_method, ''),
                 coalesce(${WAT('f.paid_at')}, ''), f.liability
            FROM refunds f JOIN branches b ON b.id = f.branch_id
            LEFT JOIN receipts r ON r.order_id = f.order_id
           WHERE ${where(s, { org: 'f.organisation_id', branch: 'f.branch_id', time: 'f.created_at' })}
           ORDER BY f.created_at, f.id`,
      limit,
    ),
  }),
  disputes: async (tx, s, limit) => ({
    columns: [
      'opened_at_wat',
      'receipt_number',
      'amount_naira',
      'status',
      'due_at_wat',
      'liability',
    ],
    rows: await rows(
      tx,
      sql`SELECT ${WAT('d.created_at')}, coalesce(r.receipt_number, ''), ${NAIRA('d.amount_kobo')},
                 d.status, ${WAT('d.due_at')}, d.liability
            FROM disputes d JOIN orders o ON o.id = d.order_id
            LEFT JOIN receipts r ON r.order_id = d.order_id
           WHERE ${where(s, { org: 'd.organisation_id', branch: 'o.branch_id', time: 'd.created_at' })}
           ORDER BY d.created_at, d.id`,
      limit,
    ),
  }),
  support_tickets: async (tx, s, limit) => ({
    columns: [
      'ticket_number',
      'branch',
      'category',
      'status',
      'opened_at_wat',
      'first_reply_at_wat',
      'resolved_at_wat',
    ],
    rows: await rows(
      tx,
      sql`SELECT t.ticket_number, b.name, t.category, t.status, ${WAT('t.created_at')},
                 coalesce(${WAT('t.first_replied_at')}, ''), coalesce(${WAT('t.resolved_at')}, '')
            FROM support_tickets t JOIN branches b ON b.id = t.branch_id
           WHERE ${where(s, { org: 't.organisation_id', branch: 't.branch_id', time: 't.created_at' })}
           ORDER BY t.created_at, t.id`,
      limit,
    ),
  }),
  reconciliation: async (tx, s, limit) => ({
    columns: [
      'business_date',
      'branch',
      'subject',
      'cause',
      'detail',
      'status',
      'resolution_reason',
    ],
    rows: await rows(
      tx,
      sql`SELECT r.business_date::text, coalesce(b.name, ''), i.subject_type, i.cause, i.detail,
                 i.status, coalesce(i.resolution_reason, '')
            FROM reconciliation_items i JOIN reconciliation_runs r ON r.id = i.run_id
            LEFT JOIN branches b ON b.id = i.branch_id
           WHERE ${where(s, { org: 'i.organisation_id', branch: 'i.branch_id', time: 'i.created_at' })}
           ORDER BY r.business_date, i.id`,
      limit,
    ),
  }),
  audit_log: async (tx, s, limit) => ({
    columns: ['occurred_at_wat', 'actor', 'role', 'action', 'target_type', 'target_id', 'reason'],
    rows: await rows(
      tx,
      sql`SELECT ${WAT('a.occurred_at')}, coalesce(u.name, a.actor_type), coalesce(a.actor_role, ''),
                 a.action, a.target_type, coalesce(a.target_id::text, ''), coalesce(a.reason, '')
            FROM audit.audit_log a LEFT JOIN users u ON u.id = a.actor_id
           WHERE ${where(s, { org: 'a.organisation_id', branch: null, time: 'a.occurred_at' })}
           ORDER BY a.occurred_at, a.id`,
      limit,
    ),
  }),
  shoppers: async (tx, s, limit) => ({
    columns: ['shopper_ref', 'visits', 'stars', 'last_visit_at_wat'],
    rows: await rows(
      tx,
      sql`SELECT 'S-' || upper(right(replace(o.shopper_id::text, '-', ''), 8)), count(*)::int,
                 coalesce((SELECT sum(delta)::int FROM star_ledger l WHERE l.shopper_id = o.shopper_id
                    AND (${s.organisationId}::uuid IS NULL OR l.organisation_id = ${s.organisationId}::uuid)), 0),
                 ${WAT('max(o.paid_at)')}
            FROM orders o
           WHERE o.shopper_id IS NOT NULL AND o.status NOT IN ('created', 'pending', 'failed')
             AND ${where(s, { org: 'o.organisation_id', branch: 'o.branch_id', time: 'o.paid_at' })}
           GROUP BY o.shopper_id ORDER BY count(*) DESC, o.shopper_id`,
      limit,
    ),
  }),
  stores: async (tx, s, limit) => ({
    columns: ['store', 'legal_name', 'status', 'plan', 'fee_bps', 'branches', 'created_at_wat'],
    rows: await rows(
      tx,
      sql`SELECT og.name, og.legal_name, og.status, og.plan, og.platform_fee_bps,
                 (SELECT count(*)::int FROM branches b WHERE b.organisation_id = og.id),
                 ${WAT('og.created_at')}
            FROM organisations og
           WHERE ${where(s, { org: 'og.id', branch: null, time: 'og.created_at' })}
           ORDER BY og.name`,
      limit,
    ),
  }),
};
DATASETS.transactions = DATASETS.receipts as Builder;

/** SD-05: every export is in the audit log, where head office sees it (RB-07). */
export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string | null;
    exportId: string;
    after: unknown;
    requestId: string | null;
    ipHash: Buffer | null;
  },
) {
  await tx.insert(auditLogInAudit).values({
    actorType: 'user',
    actorId: row.actorId,
    actorRole: row.actorRole,
    organisationId: row.organisationId,
    branchId: null,
    action: 'export.create',
    targetType: 'export',
    targetId: row.exportId,
    before: null,
    after: row.after,
    reason: null,
    requestId: row.requestId,
    ipHash: row.ipHash,
  });
}

/** A store's own exports (asked for by its staff), newest first; one person's when `requestedBy`. */
export async function storeExports(
  tx: Tx,
  filter: {
    organisationId: string;
    requestedBy: string | null;
    before: string | null;
    limit: number;
  },
) {
  const result = await tx.execute<{ id: string; requested_by_name: string | null }>(sql`
    SELECT e.id, u.name AS requested_by_name
      FROM exports e JOIN users u ON u.id = e.requested_by
     WHERE e.organisation_id = ${filter.organisationId}::uuid
       AND u.organisation_id = ${filter.organisationId}::uuid
       AND (${filter.requestedBy}::uuid IS NULL OR e.requested_by = ${filter.requestedBy}::uuid)
       AND (${filter.before}::uuid IS NULL OR e.id < ${filter.before}::uuid)
     ORDER BY e.id DESC
     LIMIT ${filter.limit}`);
  const ids = result.rows.map((r) => r.id);
  if (ids.length === 0) return [];
  const rows = await tx.select().from(exportsTable).where(inArray(exportsTable.id, ids));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return result.rows.flatMap((r) => {
    const row = byId.get(r.id);
    return row
      ? [
          {
            ...row,
            requesterOrganisationId: filter.organisationId,
            requestedByName: r.requested_by_name,
          },
        ]
      : [];
  });
}
