// Only this file reads the audit schema for people (audit.audit_log, audit.personal_data_access).
// Writes stay with each module (they audit inside their own transactions); this module only reads.
import { sql } from 'drizzle-orm';

import type { Tx } from '../../platform/db.ts';

export interface AuditRow {
  id: string;
  occurredAt: Date;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  branchId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  organisationName: string | null;
  ipMasked: string | null;
}

/** The audit log, newest first: one store's (organisationId) or everything (null). */
export async function auditLog(
  tx: Tx,
  filter: {
    organisationId: string | null;
    action: string | null;
    q?: string | null;
    from: Date | null;
    to: Date | null;
    before: string | null;
    limit: number;
  },
) {
  // Free text (gap 100): what was done, why, by whom, to which store; a target ID exactly.
  const q =
    filter.q === undefined || filter.q === null
      ? null
      : `%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const result = await tx.execute<{
    id: string;
    occurred_at: Date | string;
    actor_name: string | null;
    actor_type: string;
    actor_role: string | null;
    action: string;
    target_type: string;
    target_id: string | null;
    branch_id: string | null;
    before: unknown;
    after: unknown;
    reason: string | null;
    organisation_name: string | null;
    ip_masked: string | null;
  }>(sql`
    SELECT a.id, a.occurred_at, u.name AS actor_name, a.actor_type, a.actor_role, a.action,
           a.target_type, a.target_id, a.branch_id, a.before, a.after, a.reason,
           og.name AS organisation_name, a.ip_masked
      FROM audit.audit_log a LEFT JOIN users u ON u.id = a.actor_id
      LEFT JOIN organisations og ON og.id = a.organisation_id
     WHERE (${filter.organisationId}::uuid IS NULL OR a.organisation_id = ${filter.organisationId}::uuid)
       AND (${filter.action}::text IS NULL OR a.action LIKE ${filter.action} || '%')
       AND (${q}::text IS NULL
            OR a.action ILIKE ${q} OR a.reason ILIKE ${q} OR u.name ILIKE ${q}
            OR og.name ILIKE ${q} OR a.target_type ILIKE ${q} OR a.target_id::text = ${filter.q ?? null})
       AND (${filter.from?.toISOString() ?? null}::timestamptz IS NULL
            OR a.occurred_at >= ${filter.from?.toISOString() ?? null}::timestamptz)
       AND (${filter.to?.toISOString() ?? null}::timestamptz IS NULL
            OR a.occurred_at < ${filter.to?.toISOString() ?? null}::timestamptz)
       AND (${filter.before}::uuid IS NULL OR a.id < ${filter.before}::uuid)
     ORDER BY a.id DESC
     LIMIT ${filter.limit}`);
  const object = (v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  return result.rows.map((r): AuditRow => ({
    id: r.id,
    occurredAt: new Date(r.occurred_at),
    // Skipa's own jobs and the shopper app have no staff name.
    actorName: r.actor_name ?? (r.actor_type === 'user' ? 'Former staff member' : 'Skipa'),
    actorRole: r.actor_role ?? r.actor_type,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    branchId: r.branch_id,
    before: object(r.before),
    after: object(r.after),
    reason: r.reason,
    organisationName: r.organisation_name,
    ipMasked: r.ip_masked,
  }));
}

/**
 * RB-07: when Skipa staff looked at this store's data — personal-data grants for the store and
 * "view as store" sessions — newest first.
 */
export async function adminAccessLog(
  tx: Tx,
  organisationId: string,
  before: string | null,
  limit: number,
) {
  const result = await tx.execute<{
    id: string;
    admin_name: string | null;
    subject_type: string;
    subject_id: string | null;
    order_number: string | null;
    reason: string;
    granted_at: Date | string;
  }>(sql`
    SELECT * FROM (
      SELECT g.id, u.name AS admin_name, g.subject_type, g.subject_id, o.order_number, g.reason,
             g.granted_at
        FROM audit.personal_data_access g LEFT JOIN users u ON u.id = g.admin_user_id
        LEFT JOIN orders o ON g.subject_type = 'order' AND o.id = g.subject_id
       WHERE g.organisation_id = ${organisationId}
      UNION ALL
      SELECT a.id, u.name, 'view_as', NULL::uuid, NULL::text, coalesce(a.reason, ''), a.occurred_at
        FROM audit.audit_log a LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.organisation_id = ${organisationId} AND a.action = 'admin.view_as') x
     WHERE (${before}::uuid IS NULL OR x.id < ${before}::uuid)
     ORDER BY x.id DESC
     LIMIT ${limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    adminName: r.admin_name ?? 'Skipa',
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    orderNumber: r.order_number,
    reason: r.reason,
    grantedAt: new Date(r.granted_at).toISOString(),
  }));
}
