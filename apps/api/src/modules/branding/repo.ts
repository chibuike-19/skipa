// Only this file touches branding_versions (writes) and brand_assets. Tenancy reads the published
// version for check-in, receipts and store pages (tenancy/repo.ts publishedBranding).
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  brandAssets,
  brandingVersions,
  organisations,
  users,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type VersionRow = Omit<typeof brandingVersions.$inferSelect, 'updatedBy'> & {
  publishedByName: string | null;
  updatedByName: string | null;
};
export type AssetRow = typeof brandAssets.$inferSelect;

/** The columns a draft carries over from the editor (or from a restored version). */
export interface DraftColumns {
  displayName: string;
  logoSquareKey: string | null;
  logoWideKey: string | null;
  coverKey: string | null;
  primaryColor: string;
  accentColor: string;
  derivedTokens: unknown;
  contrastReport: unknown;
  welcomeMessage: string | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
  socialLinks: unknown;
  qrSignDesign: unknown;
}

const versionColumns = {
  id: brandingVersions.id,
  organisationId: brandingVersions.organisationId,
  version: brandingVersions.version,
  status: brandingVersions.status,
  displayName: brandingVersions.displayName,
  logoSquareKey: brandingVersions.logoSquareKey,
  logoWideKey: brandingVersions.logoWideKey,
  coverKey: brandingVersions.coverKey,
  primaryColor: brandingVersions.primaryColor,
  accentColor: brandingVersions.accentColor,
  derivedTokens: brandingVersions.derivedTokens,
  contrastReport: brandingVersions.contrastReport,
  welcomeMessage: brandingVersions.welcomeMessage,
  receiptHeader: brandingVersions.receiptHeader,
  receiptFooter: brandingVersions.receiptFooter,
  socialLinks: brandingVersions.socialLinks,
  qrSignDesign: brandingVersions.qrSignDesign,
  createdBy: brandingVersions.createdBy,
  publishedBy: brandingVersions.publishedBy,
  publishedAt: brandingVersions.publishedAt,
  createdAt: brandingVersions.createdAt,
  publishedByName: users.name,
  updatedAt: brandingVersions.updatedAt,
  updatedByName: sql<
    string | null
  >`(SELECT u2.name FROM users u2 WHERE u2.id = ${brandingVersions.updatedBy})`,
};

function selectVersions(tx: Tx) {
  return tx
    .select(versionColumns)
    .from(brandingVersions)
    .leftJoin(users, eq(users.id, brandingVersions.publishedBy));
}

/** Every version of a store's branding, newest first (draft, live, history). */
export async function versions(tx: Tx, organisationId: string): Promise<VersionRow[]> {
  return selectVersions(tx)
    .where(eq(brandingVersions.organisationId, organisationId))
    .orderBy(desc(brandingVersions.version));
}

export async function versionById(tx: Tx, organisationId: string, id: string) {
  const [row] = await selectVersions(tx).where(
    and(eq(brandingVersions.organisationId, organisationId), eq(brandingVersions.id, id)),
  );
  return row;
}

export async function versionWithStatus(
  tx: Tx,
  organisationId: string,
  status: 'draft' | 'published',
) {
  const [row] = await selectVersions(tx).where(
    and(eq(brandingVersions.organisationId, organisationId), eq(brandingVersions.status, status)),
  );
  return row;
}

/** Serialises branding changes per store (draft saves, publish, restore, reset). */
export async function lockOrganisation(tx: Tx, organisationId: string) {
  const result = await tx.execute<{ name: string; status: string }>(sql`
    SELECT name, status FROM organisations WHERE id = ${organisationId} FOR UPDATE`);
  return result.rows[0];
}

export async function insertDraft(
  tx: Tx,
  row: DraftColumns & { organisationId: string; createdBy: string; now: Date },
) {
  const { now, ...values } = row;
  const result = await tx.execute<{ next: number }>(sql`
    SELECT coalesce(max(version), 0) + 1 AS next FROM branding_versions
     WHERE organisation_id = ${row.organisationId}`);
  const [created] = await tx
    .insert(brandingVersions)
    .values({
      ...values,
      version: result.rows[0]?.next ?? 1,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      updatedBy: row.createdBy,
    })
    .returning({ id: brandingVersions.id });
  if (!created) throw new Error('draft insert returned no row');
  return created.id;
}

export async function updateDraft(
  tx: Tx,
  id: string,
  columns: DraftColumns,
  createdBy: string,
  now: Date,
) {
  await tx
    .update(brandingVersions)
    .set({ ...columns, createdBy, updatedBy: createdBy, updatedAt: now })
    .where(and(eq(brandingVersions.id, id), eq(brandingVersions.status, 'draft')));
}

/** The live version (if any) becomes history; returns its id. */
export async function supersedePublished(tx: Tx, organisationId: string) {
  const rows = await tx
    .update(brandingVersions)
    .set({ status: 'superseded' })
    .where(
      and(
        eq(brandingVersions.organisationId, organisationId),
        eq(brandingVersions.status, 'published'),
      ),
    )
    .returning({ id: brandingVersions.id });
  return rows[0]?.id;
}

export async function markPublished(
  tx: Tx,
  id: string,
  columns: { derivedTokens: unknown; contrastReport: unknown },
  by: string,
  now: Date,
) {
  await tx
    .update(brandingVersions)
    .set({ ...columns, status: 'published', publishedBy: by, publishedAt: now })
    .where(and(eq(brandingVersions.id, id), eq(brandingVersions.status, 'draft')));
}

/** Every store's live branding, with the store's name (BR-09). */
export async function allPublished(tx: Tx) {
  return selectVersions(tx)
    .where(eq(brandingVersions.status, 'published'))
    .orderBy(desc(brandingVersions.publishedAt));
}

export async function organisationNames(tx: Tx, ids: readonly string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const rows = await tx
    .select({ id: organisations.id, name: organisations.name })
    .from(organisations)
    .where(inArray(organisations.id, [...ids]));
  return new Map(rows.map((r) => [r.id, r.name]));
}

// ---- images ------------------------------------------------------------------------------------

/** The same image uploaded again (same key) returns the existing row. */
export async function insertAsset(
  tx: Tx,
  row: Omit<typeof brandAssets.$inferInsert, 'id' | 'createdAt'> & { now: Date },
) {
  const { now, ...values } = row;
  const [created] = await tx
    .insert(brandAssets)
    .values({ ...values, createdAt: now })
    .onConflictDoUpdate({
      target: brandAssets.storageKey,
      // The same image again keeps its row; the name is the latest upload's.
      set: { storageKey: sql`EXCLUDED.storage_key`, fileName: sql`EXCLUDED.file_name` },
    })
    .returning();
  if (!created) throw new Error('asset insert returned no row');
  return created;
}

export async function assetsByIds(tx: Tx, organisationId: string, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return tx
    .select()
    .from(brandAssets)
    .where(and(eq(brandAssets.organisationId, organisationId), inArray(brandAssets.id, [...ids])));
}

export async function assetsByKeys(tx: Tx, keys: readonly string[]) {
  if (keys.length === 0) return [];
  return tx
    .select()
    .from(brandAssets)
    .where(inArray(brandAssets.storageKey, [...keys]));
}

// ---- audit -------------------------------------------------------------------------------------

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string;
    action: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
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
    action: row.action,
    targetType: 'branding',
    targetId: row.targetId,
    before: row.before,
    after: row.after,
    reason: row.reason,
    requestId: row.requestId,
    ipHash: row.ipHash,
  });
}
