// Only this file touches pii.data_requests, and with identity it is the only place that touches the
// other pii.* tables (brief §4). Shopper exports read other modules' tables (never write them); a
// deletion or offboarding rewrites personal data in place and keeps financial records (AD §7.6).
import { randomBytes } from 'node:crypto';

import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import { auditLogInAudit, dataRequestsInPii } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type DataRequestRow = typeof dataRequestsInPii.$inferSelect;

const iso = (d: Date) => d.toISOString();

// ---- requests ----------------------------------------------------------------------------------

/** The shopper's status and the stores they have visited (copied onto a new request). */
export async function shopperForRequest(tx: Tx, shopperId: string) {
  const result = await tx.execute<{ status: string; organisation_ids: string[] }>(sql`
    SELECT s.status,
           coalesce(array_agg(v.organisation_id ORDER BY v.organisation_id)
                    FILTER (WHERE v.organisation_id IS NOT NULL), '{}') AS organisation_ids
      FROM pii.shoppers s LEFT JOIN pii.visited_stores v ON v.shopper_id = s.id
     WHERE s.id = ${shopperId}
     GROUP BY s.status`);
  const row = result.rows[0];
  return row ? { status: row.status, organisationIds: row.organisation_ids } : undefined;
}

/** Serialises requests per shopper so two taps cannot open two of the same kind. */
export async function lockShopper(tx: Tx, shopperId: string) {
  await tx.execute(sql`SELECT id FROM pii.shoppers WHERE id = ${shopperId} FOR UPDATE`);
}

export async function openRequest(tx: Tx, shopperId: string, type: 'export' | 'delete') {
  const [row] = await tx
    .select({ id: dataRequestsInPii.id })
    .from(dataRequestsInPii)
    .where(
      and(
        eq(dataRequestsInPii.shopperId, shopperId),
        eq(dataRequestsInPii.type, type),
        inArray(dataRequestsInPii.status, ['received', 'in_progress']),
      ),
    );
  return row;
}

export async function insertShopperRequest(
  tx: Tx,
  row: {
    shopperId: string;
    type: 'export' | 'delete';
    organisationIds: string[];
    dueAt: Date;
    now: Date;
  },
) {
  const [created] = await tx
    .insert(dataRequestsInPii)
    .values({
      shopperId: row.shopperId,
      type: row.type,
      organisationIds: row.organisationIds,
      dueAt: row.dueAt,
      createdAt: row.now,
    })
    .returning();
  if (!created) throw new Error('data request insert returned no row');
  return created;
}

export async function shopperRequests(tx: Tx, shopperId: string) {
  return tx
    .select()
    .from(dataRequestsInPii)
    .where(eq(dataRequestsInPii.shopperId, shopperId))
    .orderBy(desc(dataRequestsInPii.createdAt), desc(dataRequestsInPii.id));
}

export async function requestById(tx: Tx, id: string) {
  const [row] = await tx.select().from(dataRequestsInPii).where(eq(dataRequestsInPii.id, id));
  return row;
}

/** Shopper requests for a store: from shoppers who had visited it when they asked. */
export async function storeRequests(tx: Tx, organisationId: string) {
  return tx
    .select()
    .from(dataRequestsInPii)
    .where(
      and(
        inArray(dataRequestsInPii.type, ['export', 'delete']),
        sql`${dataRequestsInPii.organisationIds} @> ARRAY[${organisationId}]::uuid[]`,
      ),
    )
    .orderBy(desc(dataRequestsInPii.createdAt), desc(dataRequestsInPii.id))
    .limit(500);
}

/** Shopper requests to work on: new ones, and ones a crashed run left in progress 30 min ago. */
export async function pendingShopperRequestIds(tx: Tx, now: Date, limit: number) {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT id FROM pii.data_requests
     WHERE type IN ('export', 'delete')
       AND (status = 'received'
            OR (status = 'in_progress' AND started_at < ${iso(now)}::timestamptz - interval '30 minutes'))
     ORDER BY created_at, id
     LIMIT ${limit}`);
  return result.rows.map((r) => r.id);
}

/** Take one request for this run; undefined if another run has it or it is done. */
export async function claimRequest(tx: Tx, id: string, now: Date) {
  const result = await tx.execute<{ id: string }>(sql`
    UPDATE pii.data_requests SET status = 'in_progress', started_at = ${iso(now)}::timestamptz
     WHERE id = (SELECT id FROM pii.data_requests
                  WHERE id = ${id}
                    AND (status = 'received'
                         OR (status = 'in_progress'
                             AND started_at < ${iso(now)}::timestamptz - interval '30 minutes'))
                  FOR UPDATE SKIP LOCKED)
    RETURNING id`);
  if (result.rows.length === 0) return undefined;
  return requestById(tx, id);
}

export async function completeRequest(
  tx: Tx,
  id: string,
  outcome: { status: 'completed' | 'rejected'; now: Date; fileKey?: string | null },
) {
  await tx
    .update(dataRequestsInPii)
    .set({
      status: outcome.status,
      completedAt: outcome.now,
      ...(outcome.fileKey !== undefined && { fileKey: outcome.fileKey }),
    })
    .where(eq(dataRequestsInPii.id, id));
}

/** Requests not done with less than `days` left (PRIV-001). */
export async function requestsDueSoon(tx: Tx, now: Date, days: number) {
  const result = await tx.execute<{
    id: string;
    type: string;
    organisation_id: string | null;
    due_at: Date;
  }>(sql`
    SELECT id, type, organisation_id, due_at FROM pii.data_requests
     WHERE status IN ('received', 'in_progress')
       AND due_at < ${iso(now)}::timestamptz + make_interval(days => ${days})
     ORDER BY due_at`);
  return result.rows.map((r) => ({
    id: r.id,
    type: r.type,
    organisationId: r.organisation_id,
    dueAt: new Date(r.due_at),
  }));
}

// ---- shopper export (NF-16) --------------------------------------------------------------------

export interface ShopperProfileRow {
  id: string;
  name: string;
  phoneEnc: Buffer;
  emailEnc: Buffer | null;
  emailReceipts: boolean;
  avatar: string;
  status: string;
  createdAt: Date;
}

export async function shopperProfile(tx: Tx, shopperId: string) {
  const result = await tx.execute<{
    id: string;
    name: string;
    phone_enc: Buffer;
    email_enc: Buffer | null;
    email_receipts: boolean;
    avatar: string;
    status: string;
    created_at: Date;
  }>(sql`
    SELECT id, name, phone_enc, email_enc, email_receipts, avatar, status, created_at
      FROM pii.shoppers WHERE id = ${shopperId}`);
  const r = result.rows[0];
  if (!r) return undefined;
  return {
    id: r.id,
    name: r.name,
    phoneEnc: r.phone_enc,
    emailEnc: r.email_enc,
    emailReceipts: r.email_receipts,
    avatar: r.avatar,
    status: r.status,
    createdAt: new Date(r.created_at),
  } satisfies ShopperProfileRow;
}

/**
 * Everything Skipa holds about a shopper, apart from the profile itself: consents, stores
 * visited, devices, orders with items and receipts, refunds, stars and support conversations
 * (internal notes left out). Times are ISO UTC; money in kobo, as in the API.
 */
export async function shopperRecords(tx: Tx, shopperId: string) {
  // One transaction client runs one query at a time, so these run in turn.
  const rows = (query: ReturnType<typeof sql>) => async () => (await tx.execute(query)).rows;
  const [consents, visitedStores, devices, orders, refunds, stars, tickets] = await inTurn([
    rows(sql`
      SELECT c.kind, o.name AS store, c.notice_version AS "noticeVersion", c.granted,
             c.recorded_at AS "recordedAt"
        FROM pii.consents c LEFT JOIN organisations o ON o.id = c.organisation_id
       WHERE c.shopper_id = ${shopperId} ORDER BY c.recorded_at, c.id`),
    rows(sql`
      SELECT o.name AS store, v.first_visit_at AS "firstVisitAt", v.last_visit_at AS "lastVisitAt"
        FROM pii.visited_stores v JOIN organisations o ON o.id = v.organisation_id
       WHERE v.shopper_id = ${shopperId} ORDER BY v.first_visit_at`),
    rows(sql`
      SELECT d.id, d.platform, sd.linked_at AS "linkedAt"
        FROM pii.shopper_devices sd JOIN devices d ON d.id = sd.device_id
       WHERE sd.shopper_id = ${shopperId} ORDER BY sd.linked_at`),
    rows(sql`
      SELECT o.order_number AS "orderNumber", org.name AS store, b.name AS branch, o.status,
             o.total_kobo::float8 AS "totalKobo", o.created_at AS "createdAt", o.paid_at AS "paidAt",
             r.receipt_number AS "receiptNumber",
             coalesce((SELECT json_agg(json_build_object(
                         'name', i.name, 'barcode', i.barcode, 'quantity', i.quantity,
                         'unitPriceKobo', i.unit_price_kobo, 'lineTotalKobo', i.line_total_kobo)
                       ORDER BY i.id)
                         FROM order_items i WHERE i.order_id = o.id), '[]') AS items
        FROM orders o
        JOIN organisations org ON org.id = o.organisation_id
        JOIN branches b ON b.id = o.branch_id
        LEFT JOIN receipts r ON r.order_id = o.id
       WHERE o.shopper_id = ${shopperId} ORDER BY o.created_at, o.id`),
    rows(sql`
      SELECT o.order_number AS "orderNumber", f.reason, f.note, f.amount_kobo::float8 AS "amountKobo",
             f.status, f.created_at AS "requestedAt", f.paid_at AS "paidAt",
             f.payment_method AS "paymentMethod"
        FROM refunds f JOIN orders o ON o.id = f.order_id
       WHERE f.requested_by_shopper_id = ${shopperId} OR o.shopper_id = ${shopperId}
       ORDER BY f.created_at, f.id`),
    rows(sql`
      SELECT org.name AS store, s.delta, s.reason, s.created_at AS "createdAt"
        FROM star_ledger s JOIN organisations org ON org.id = s.organisation_id
       WHERE s.shopper_id = ${shopperId} ORDER BY s.created_at, s.id`),
    rows(sql`
      SELECT t.ticket_number AS "ticketNumber", org.name AS store, t.category, t.status,
             t.created_at AS "createdAt", t.resolved_at AS "resolvedAt", t.rating,
             coalesce((SELECT json_agg(json_build_object(
                         'from', m.author_type, 'body', m.body, 'sentAt', m.created_at)
                       ORDER BY m.created_at, m.id)
                         FROM support_messages m
                        WHERE m.ticket_id = t.id AND NOT m.internal_note), '[]') AS messages
        FROM support_tickets t JOIN organisations org ON org.id = t.organisation_id
       WHERE t.shopper_id = ${shopperId} ORDER BY t.created_at, t.id`),
  ]);
  return { consents, visitedStores, devices, orders, refunds, stars, supportTickets: tickets };
}

async function inTurn<T>(steps: readonly (() => Promise<T>)[]) {
  const out: T[] = [];
  for (const step of steps) out.push(await step());
  return out;
}

// ---- shopper deletion (NF-16, AD §7.6) ---------------------------------------------------------

/**
 * Removes a shopper's personal data and keeps a tombstone row, so orders, receipts, refunds,
 * stars, consents and tickets still point at an id that now names nobody. Returns the export
 * files of the shopper's own data requests, which the caller deletes from disk.
 */
export async function deleteShopper(tx: Tx, shopperId: string, now: Date) {
  const [shopper] = (
    await tx.execute<{ phone_hmac: Buffer; email_hmac: Buffer | null }>(sql`
      SELECT phone_hmac, email_hmac FROM pii.shoppers WHERE id = ${shopperId} FOR UPDATE`)
  ).rows;
  if (!shopper) return { files: [] as string[] };
  const devices = (
    await tx.execute<{ device_id: string }>(sql`
      SELECT device_id FROM pii.shopper_devices WHERE shopper_id = ${shopperId}`)
  ).rows.map((r) => r.device_id);
  const deviceList =
    devices.length === 0
      ? sql`NULL`
      : sql.join(
          devices.map((d) => sql`${d}::uuid`),
          sql`, `,
        );

  // Guest contact emails given on this shopper's tickets, refunds or devices.
  const contacts = (
    await tx.execute<{ id: string }>(sql`
      SELECT c.id FROM pii.contact_details c
       WHERE c.device_id IN (${deviceList})
          OR c.id IN (SELECT guest_contact_id FROM support_tickets WHERE shopper_id = ${shopperId})
          OR c.id IN (SELECT contact_detail_id FROM refunds WHERE requested_by_shopper_id = ${shopperId})`)
  ).rows.map((r) => r.id);
  await deleteContactDetails(tx, contacts);

  await tx.execute(sql`
    UPDATE sessions SET revoked_at = ${iso(now)}::timestamptz, revoked_reason = 'shopper_deleted'
     WHERE subject_type = 'shopper' AND subject_id = ${shopperId} AND revoked_at IS NULL`);
  await tx.execute(sql`DELETE FROM pii.shopper_devices WHERE shopper_id = ${shopperId}`);
  await tx.execute(sql`DELETE FROM pii.visited_stores WHERE shopper_id = ${shopperId}`);
  await tx.execute(sql`
    UPDATE notifications SET destination_masked = NULL
     WHERE recipient_type = 'shopper' AND recipient_id = ${shopperId}`);
  const hmacs = [shopper.phone_hmac, ...(shopper.email_hmac ? [shopper.email_hmac] : [])];
  await tx.execute(sql`
    DELETE FROM otp_challenges WHERE destination_hmac IN (${sql.join(
      hmacs.map((h) => sql`${h}`),
      sql`, `,
    )})`);
  await tx.execute(sql`
    UPDATE pii.shoppers
       SET name = 'Deleted shopper', phone_hmac = ${randomBytes(32)}, phone_enc = '\\x'::bytea,
           phone_masked = '', email_enc = NULL, email_hmac = NULL, email_receipts = false,
           avatar = 'tomi', status = 'deleted', suspended_reason = NULL,
           deleted_at = ${iso(now)}::timestamptz
     WHERE id = ${shopperId}`);
  const files = (
    await tx.execute<{ file_key: string }>(sql`
      SELECT file_key FROM pii.data_requests
       WHERE shopper_id = ${shopperId} AND file_key IS NOT NULL FOR UPDATE`)
  ).rows.map((r) => r.file_key);
  await tx.execute(sql`
    UPDATE pii.data_requests SET file_key = NULL
     WHERE shopper_id = ${shopperId} AND file_key IS NOT NULL`);
  return { files };
}

/** Delete guest contact rows after unlinking the tickets and refunds that point at them. */
async function deleteContactDetails(tx: Tx, ids: readonly string[]) {
  if (ids.length === 0) return 0;
  const list = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  await tx.execute(
    sql`UPDATE support_tickets SET guest_contact_id = NULL WHERE guest_contact_id IN (${list})`,
  );
  await tx.execute(
    sql`UPDATE refunds SET contact_detail_id = NULL WHERE contact_detail_id IN (${list})`,
  );
  const result = await tx.execute(sql`DELETE FROM pii.contact_details WHERE id IN (${list})`);
  return result.rowCount ?? 0;
}

// ---- retention (AD §7.6) -----------------------------------------------------------------------

/** Guest contact emails past their keep date, unless their ticket or refund is open again. */
export async function purgeContactDetails(tx: Tx, now: Date) {
  const ids = (
    await tx.execute<{ id: string }>(sql`
      SELECT c.id FROM pii.contact_details c
       WHERE c.expires_at < ${iso(now)}::timestamptz
         AND NOT EXISTS (SELECT 1 FROM support_tickets t
                          WHERE t.guest_contact_id = c.id AND t.status <> 'resolved')
         AND NOT EXISTS (SELECT 1 FROM refunds f
                          WHERE f.contact_detail_id = c.id
                            AND f.status NOT IN ('paid', 'declined'))
       LIMIT 5000`)
  ).rows.map((r) => r.id);
  return deleteContactDetails(tx, ids);
}

/** Sessions and sign-in codes 30 days after they ended; idempotency keys after their 24 hours. */
export async function purgeAuthRecords(tx: Tx, now: Date) {
  const sessions = await tx.execute(sql`
    DELETE FROM sessions
     WHERE coalesce(revoked_at,
                    least(absolute_expires_at,
                          last_seen_at + make_interval(secs => idle_timeout_seconds)))
           < ${iso(now)}::timestamptz - interval '30 days'`);
  const codes = await tx.execute(sql`
    DELETE FROM otp_challenges WHERE expires_at < ${iso(now)}::timestamptz - interval '30 days'`);
  const keys = await tx.execute(sql`
    DELETE FROM idempotency_keys WHERE expires_at < ${iso(now)}::timestamptz`);
  return {
    sessions: sessions.rowCount ?? 0,
    codes: codes.rowCount ?? 0,
    idempotencyKeys: keys.rowCount ?? 0,
  };
}

/** Error index rows older than 24 months (ER-04). */
export async function purgeErrorEvents(tx: Tx, now: Date) {
  const result = await tx.execute(sql`
    DELETE FROM error_events WHERE occurred_at < ${iso(now)}::timestamptz - interval '24 months'`);
  return result.rowCount ?? 0;
}

/** Export files older than 7 days: the row stays (it is in the audit log), the file goes. */
export async function oldExportFiles(tx: Tx, now: Date) {
  const result = await tx.execute<{ id: string; storage_key: string }>(sql`
    SELECT id, storage_key FROM exports
     WHERE storage_key IS NOT NULL AND completed_at < ${iso(now)}::timestamptz - interval '7 days'
     LIMIT 5000`);
  return result.rows.map((r) => ({ id: r.id, key: r.storage_key }));
}

export async function forgetExportFile(tx: Tx, id: string) {
  await tx.execute(sql`
    UPDATE exports SET storage_key = NULL,
           status = CASE WHEN status = 'ready' THEN 'expired' ELSE status END
     WHERE id = ${id}`);
}

/** Shopper export files whose 7-day link has ended. */
export async function oldRequestFiles(tx: Tx, now: Date) {
  const result = await tx.execute<{ id: string; file_key: string }>(sql`
    SELECT id, file_key FROM pii.data_requests
     WHERE file_key IS NOT NULL AND completed_at < ${iso(now)}::timestamptz - interval '7 days'
     LIMIT 5000`);
  return result.rows.map((r) => ({ id: r.id, key: r.file_key }));
}

export async function forgetRequestFile(tx: Tx, id: string) {
  await tx.update(dataRequestsInPii).set({ fileKey: null }).where(eq(dataRequestsInPii.id, id));
}

// ---- store offboarding (NF-17) -----------------------------------------------------------------

/** Ended stores with no offboarding yet (a missed start). */
export async function endedWithoutOffboarding(tx: Tx) {
  const result = await tx.execute<{ id: string; ended_at: Date | null }>(sql`
    SELECT o.id, o.ended_at FROM organisations o
     WHERE o.status = 'ended'
       AND NOT EXISTS (SELECT 1 FROM pii.data_requests d
                        WHERE d.type = 'store_offboarding' AND d.organisation_id = o.id)
     ORDER BY o.id`);
  return result.rows.map((r) => ({ id: r.id, endedAt: r.ended_at ? new Date(r.ended_at) : null }));
}

export async function organisationStatus(tx: Tx, organisationId: string) {
  const result = await tx.execute<{ status: string; ended_at: Date | null }>(sql`
    SELECT status, ended_at FROM organisations WHERE id = ${organisationId}`);
  const r = result.rows[0];
  return r ? { status: r.status, endedAt: r.ended_at ? new Date(r.ended_at) : null } : undefined;
}

/** Opens the store's offboarding once; false if it already has one. */
export async function insertOffboarding(
  tx: Tx,
  row: { organisationId: string; dueAt: Date; now: Date },
) {
  const created = await tx
    .insert(dataRequestsInPii)
    .values({
      organisationId: row.organisationId,
      organisationIds: [row.organisationId],
      type: 'store_offboarding',
      dueAt: row.dueAt,
      createdAt: row.now,
    })
    .onConflictDoNothing()
    .returning({ id: dataRequestsInPii.id });
  if (created.length === 0) return undefined;
  await tx.execute(sql`
    UPDATE organisations SET data_deletion_due_on = (${iso(row.dueAt)}::timestamptz AT TIME ZONE 'Africa/Lagos')::date
     WHERE id = ${row.organisationId}`);
  return created[0]?.id;
}

/** Offboardings whose 30 days are up, locked for this run. */
export async function dueOffboardings(tx: Tx, now: Date) {
  const result = await tx.execute<{ id: string; organisation_id: string }>(sql`
    SELECT id, organisation_id FROM pii.data_requests
     WHERE type = 'store_offboarding' AND status IN ('received', 'in_progress')
       AND due_at <= ${iso(now)}::timestamptz
     ORDER BY due_at
     FOR UPDATE SKIP LOCKED`);
  return result.rows.map((r) => ({ id: r.id, organisationId: r.organisation_id }));
}

/**
 * The store's personal data after offboarding: staff accounts anonymised and signed out, pending
 * invites cancelled, shoppers' links to the store and guest contact emails on its tickets and
 * refunds removed, the head office email cleared. Sales, receipts, refunds, disputes and the
 * audit log stay (7 years, AD §7.6); staff names in them were never copied, only user ids.
 */
export async function purgeOrganisation(tx: Tx, organisationId: string, now: Date) {
  const staff = await tx.execute(sql`
    UPDATE users
       SET name = 'Removed user', email = 'removed-' || id::text || '@removed.invalid',
           status = 'removed', totp_secret_enc = NULL, totp_enrolled_at = NULL
     WHERE organisation_id = ${organisationId}`);
  await tx.execute(sql`
    UPDATE sessions SET revoked_at = ${iso(now)}::timestamptz, revoked_reason = 'store_offboarded'
     WHERE revoked_at IS NULL
       AND ((subject_type = 'user'
             AND subject_id IN (SELECT id FROM users WHERE organisation_id = ${organisationId}))
            OR view_as_organisation_id = ${organisationId})`);
  await tx.execute(sql`
    UPDATE staff_invites
       SET status = CASE WHEN status = 'pending' THEN 'cancelled' ELSE status END,
           email = 'removed-' || user_id::text || '@removed.invalid'
     WHERE organisation_id = ${organisationId}`);
  await tx.execute(sql`
    DELETE FROM otp_challenges
     WHERE user_id IN (SELECT id FROM users WHERE organisation_id = ${organisationId})`);
  const visits = await tx.execute(sql`
    DELETE FROM pii.visited_stores WHERE organisation_id = ${organisationId}`);
  const contacts = (
    await tx.execute<{ id: string }>(sql`
      SELECT guest_contact_id AS id FROM support_tickets
       WHERE organisation_id = ${organisationId} AND guest_contact_id IS NOT NULL
      UNION
      SELECT contact_detail_id FROM refunds
       WHERE organisation_id = ${organisationId} AND contact_detail_id IS NOT NULL`)
  ).rows.map((r) => r.id);
  const removedContacts = await deleteContactDetails(tx, contacts);
  await tx.execute(sql`
    UPDATE notifications SET destination_masked = NULL WHERE organisation_id = ${organisationId}`);
  await tx.execute(sql`
    UPDATE organisations SET head_office_email = NULL, it_contact_name = NULL,
           it_contact_email = NULL, it_contact_phone = NULL WHERE id = ${organisationId}`);
  return {
    staff: staff.rowCount ?? 0,
    visitedStores: visits.rowCount ?? 0,
    contactDetails: removedContacts,
  };
}

// ---- audit -------------------------------------------------------------------------------------

export async function insertAudit(
  tx: Tx,
  row: {
    actorType: 'shopper' | 'job' | 'user';
    actorId: string | null;
    actorRole: string | null;
    organisationId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    after: unknown;
    requestId: string | null;
  },
) {
  await tx.insert(auditLogInAudit).values({
    actorType: row.actorType,
    actorId: row.actorId,
    actorRole: row.actorRole,
    organisationId: row.organisationId,
    branchId: null,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    before: null,
    after: row.after,
    reason: null,
    requestId: row.requestId,
    ipHash: null,
  });
}

/** Help chat questions after 30 days (HP-15; lead, 7 Dec 2026). */
export async function purgeHelpQuestions(tx: Tx, now: Date) {
  const result = await tx.execute(sql`
    DELETE FROM help_questions WHERE asked_at < ${iso(now)}::timestamptz - interval '30 days'`);
  return result.rowCount ?? 0;
}
