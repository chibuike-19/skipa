// Only this file touches the tenancy tables (branches, branch_settings, qr_codes, feature_flags,
// and the published branding a branch shows).
import { and, asc, count, desc, eq, ilike, inArray, like, or, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  branches,
  branchSettings,
  brandingVersions,
  featureFlags,
  organisations,
  platformSettings,
  qrCodes,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

// ---- platform settings ----------------------------------------------------------------------

export async function platformSetting(tx: Tx, key: string, lock = false) {
  const query = tx
    .select({ value: platformSettings.value })
    .from(platformSettings)
    .where(eq(platformSettings.key, key));
  const [row] = lock ? await query.for('update') : await query;
  return row?.value;
}

export async function savePlatformSetting(
  tx: Tx,
  key: string,
  value: unknown,
  by: string | null,
  now: Date,
) {
  await tx
    .insert(platformSettings)
    .values({ key, value, updatedBy: by, updatedAt: now })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: { value, updatedBy: by, updatedAt: now },
    });
}

// ---- branches ----------------------------------------------------------------------------------

export async function lockBranch(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({
      id: branches.id,
      organisationId: branches.organisationId,
      code: branches.code,
      status: branches.status,
      skipaEnabled: branches.skipaEnabled,
      switchedOffReason: branches.switchedOffReason,
      randomCheckRatePct: branches.randomCheckRatePct,
    })
    .from(branches)
    .where(eq(branches.id, branchId))
    .for('update');
  return row;
}

export async function setRandomCheckRate(tx: Tx, branchId: string, pct: number, now: Date) {
  await tx
    .update(branches)
    .set({ randomCheckRatePct: pct, updatedAt: now })
    .where(eq(branches.id, branchId));
}

export async function switchBranch(
  tx: Tx,
  branchId: string,
  on: boolean,
  by: string,
  reason: string,
  now: Date,
) {
  await tx
    .update(branches)
    .set(
      on
        ? {
            skipaEnabled: true,
            switchedOffReason: null,
            switchedOffAt: null,
            switchedOffBy: null,
            updatedAt: now,
          }
        : {
            skipaEnabled: false,
            switchedOffReason: reason,
            switchedOffAt: now,
            switchedOffBy: by,
            updatedAt: now,
          },
    )
    .where(eq(branches.id, branchId));
}

/** The store page of a branch, with the organisation's published branding (if any). */
export async function branchPublic(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({
      branchId: branches.id,
      organisationId: branches.organisationId,
      storeName: organisations.name,
      organisationStatus: organisations.status,
      branchName: branches.name,
      area: branches.area,
      addressLine: branches.addressLine,
      city: branches.city,
      latitude: branches.latitude,
      longitude: branches.longitude,
      openingHours: branches.openingHours,
      status: branches.status,
      skipaEnabled: branches.skipaEnabled,
      serviceDeskNote: branches.serviceDeskNote,
      phone: branches.phone,
      welcomeMessageOverride: branches.welcomeMessageOverride,
    })
    .from(branches)
    .innerJoin(organisations, eq(organisations.id, branches.organisationId))
    .where(eq(branches.id, branchId));
  return row;
}

/** Exit settings kept outside the settings form: random rate and mismatch look-back. */
export async function exitExtras(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({
      rate: branches.randomCheckRatePct,
      previousMismatchDays: sql<number>`coalesce(${branchSettings.previousMismatchDays}, 90)`,
    })
    .from(branches)
    .leftJoin(branchSettings, eq(branchSettings.branchId, branches.id))
    .where(eq(branches.id, branchId));
  return row;
}

export async function branchByCode(tx: Tx, organisationId: string, code: string) {
  const [row] = await tx
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(and(eq(branches.organisationId, organisationId), eq(branches.code, code)));
  return row;
}

export async function branchIdsOf(tx: Tx, organisationId: string) {
  const rows = await tx
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.organisationId, organisationId));
  return rows.map((r) => r.id);
}

export async function branchPhone(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({ phone: branches.phone })
    .from(branches)
    .where(eq(branches.id, branchId));
  return row?.phone ?? null;
}

export async function branchName(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({ name: branches.name, code: branches.code, organisationId: branches.organisationId })
    .from(branches)
    .where(eq(branches.id, branchId));
  return row;
}

/** What a payment needs from the branch and its organisation (PY-12, CS-07). */
export async function paymentAccount(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({
      branchId: branches.id,
      branchCode: branches.code,
      branchName: branches.name,
      organisationId: organisations.id,
      storeName: organisations.name,
      plan: organisations.plan,
      platformFeeBps: organisations.platformFeeBps,
      subaccountCode: organisations.paystackSubaccountCode,
      subaccountStatus: organisations.paystackSubaccountStatus,
    })
    .from(branches)
    .innerJoin(organisations, eq(organisations.id, branches.organisationId))
    .where(eq(branches.id, branchId));
  return row;
}

export async function publishedBranding(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({
      displayName: brandingVersions.displayName,
      logoSquareKey: brandingVersions.logoSquareKey,
      logoWideKey: brandingVersions.logoWideKey,
      coverKey: brandingVersions.coverKey,
      primaryColor: brandingVersions.primaryColor,
      accentColor: brandingVersions.accentColor,
      derivedTokens: brandingVersions.derivedTokens,
      welcomeMessage: brandingVersions.welcomeMessage,
      receiptHeader: brandingVersions.receiptHeader,
      receiptFooter: brandingVersions.receiptFooter,
      socialLinks: brandingVersions.socialLinks,
    })
    .from(brandingVersions)
    .where(
      and(
        eq(brandingVersions.organisationId, organisationId),
        eq(brandingVersions.status, 'published'),
      ),
    )
    .orderBy(desc(brandingVersions.version))
    .limit(1);
  return row;
}

// ---- settings (CS-06) --------------------------------------------------------------------------

const settingsColumns = {
  cartMaxValueKobo: branchSettings.cartMaxValueKobo,
  cartMaxItems: branchSettings.cartMaxItems,
  ruleExtraChecksEnabled: branchSettings.ruleExtraChecksEnabled,
  rulePriceThresholdEnabled: branchSettings.rulePriceThresholdEnabled,
  priceThresholdKobo: branchSettings.priceThresholdKobo,
  ruleItemCountEnabled: branchSettings.ruleItemCountEnabled,
  largeBasketItems: branchSettings.largeBasketItems,
  ruleBasketValueEnabled: branchSettings.ruleBasketValueEnabled,
  basketValueThresholdKobo: branchSettings.basketValueThresholdKobo,
  rulePreviousMismatchEnabled: branchSettings.rulePreviousMismatchEnabled,
  weightToleranceBps: branchSettings.weightToleranceBps,
  exitWindowMinutes: branchSettings.exitWindowMinutes,
  sessionTimeoutMinutes: branchSettings.sessionTimeoutMinutes,
  exitSessionIdleHours: branchSettings.exitSessionIdleHours,
  refundHeadOfficeThresholdKobo: branchSettings.refundHeadOfficeThresholdKobo,
  supportFirstReplyMinutes: branchSettings.supportFirstReplyMinutes,
  stalePriceHours: branchSettings.stalePriceHours,
  channelCardEnabled: branchSettings.channelCardEnabled,
  channelTransferEnabled: branchSettings.channelTransferEnabled,
  channelUssdEnabled: branchSettings.channelUssdEnabled,
};

export type SettingsRow = {
  [K in keyof typeof settingsColumns]: (typeof settingsColumns)[K]['_']['data'];
};
export type SettingsColumn = keyof SettingsRow;

/** A branch's settings; a branch without a row gets one with the schema defaults. */
export async function branchSettingsFor(
  tx: Tx,
  branchId: string,
  organisationId: string,
  lock = false,
): Promise<SettingsRow> {
  await tx.insert(branchSettings).values({ branchId, organisationId }).onConflictDoNothing();
  const query = tx
    .select(settingsColumns)
    .from(branchSettings)
    .where(eq(branchSettings.branchId, branchId));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw new Error('branch settings row missing after insert');
  return row;
}

export async function updateBranchSettings(
  tx: Tx,
  branchId: string,
  set: Partial<SettingsRow>,
  by: string,
  now: Date,
) {
  await tx
    .update(branchSettings)
    .set({ ...set, updatedBy: by, updatedAt: now })
    .where(eq(branchSettings.branchId, branchId));
}

// ---- QR codes (SH-01, SD-08) -------------------------------------------------------------------

export async function listQrCodes(tx: Tx, branchId: string, since: Date) {
  return tx
    .select({
      id: qrCodes.id,
      code: qrCodes.code,
      locationLabel: qrCodes.locationLabel,
      active: qrCodes.active,
      signsPrinted: qrCodes.signsPrinted,
      lastPrintedAt: qrCodes.lastPrintedAt,
      // Qualified by hand: inside a subquery Drizzle renders bare column names, and a bare "id"
      // would mean shopping_sessions.id.
      scans7d: sql<number>`(
        SELECT count(*)::int FROM shopping_sessions ss
        WHERE ss.qr_code_id = "qr_codes"."id"
          AND ss.started_at >= ${since.toISOString()}::timestamptz)`,
    })
    .from(qrCodes)
    .where(eq(qrCodes.branchId, branchId))
    .orderBy(qrCodes.code);
}

/** Codes already used with this prefix (QR-LK-ENT-…), to pick the next number. */
export async function countQrCodesWithPrefix(tx: Tx, prefix: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(qrCodes)
    .where(like(qrCodes.code, `${prefix}%`));
  return row?.n ?? 0;
}

export async function insertQrCode(
  tx: Tx,
  row: { organisationId: string; branchId: string; code: string; locationLabel: string },
): Promise<string> {
  const [inserted] = await tx.insert(qrCodes).values(row).returning({ id: qrCodes.id });
  if (!inserted) throw new Error('QR insert returned no row');
  return inserted.id;
}

export async function lockQrCode(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: qrCodes.id,
      organisationId: qrCodes.organisationId,
      branchId: qrCodes.branchId,
      code: qrCodes.code,
      locationLabel: qrCodes.locationLabel,
      active: qrCodes.active,
    })
    .from(qrCodes)
    .where(eq(qrCodes.id, id))
    .for('update');
  return row;
}

export async function recordSignPrinted(tx: Tx, id: string, now: Date) {
  await tx
    .update(qrCodes)
    .set({ signsPrinted: sql`${qrCodes.signsPrinted} + 1`, lastPrintedAt: now })
    .where(eq(qrCodes.id, id));
}

// ---- feature flags (SA-04) ---------------------------------------------------------------------

export async function featureFlag(tx: Tx, key: string) {
  const [row] = await tx
    .select({ enabled: featureFlags.enabled, rollout: featureFlags.rollout })
    .from(featureFlags)
    .where(eq(featureFlags.key, key));
  return row;
}

// ---- audit -------------------------------------------------------------------------------------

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
    ipHash: Buffer | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ...row });
}

// ---- discovery (SH-26) ---------------------------------------------------------------------------

/** Branches shoppers may find: the branch and its organisation are trading (or paused). */
const DISCOVERABLE_BRANCH = ['live', 'paused'];
const DISCOVERABLE_ORG = ['pilot', 'live', 'paused'];

export async function searchBranches(tx: Tx, q: string | undefined, limit: number) {
  const conditions = [
    inArray(branches.status, DISCOVERABLE_BRANCH),
    inArray(organisations.status, DISCOVERABLE_ORG),
  ];
  const text = q?.trim() ?? '';
  if (text !== '') {
    const pattern = `%${text.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const match = or(
      ilike(organisations.name, pattern),
      ilike(branches.name, pattern),
      ilike(branches.area, pattern),
      ilike(branches.city, pattern),
    );
    if (match) conditions.push(match);
  }
  return tx
    .select({
      branchId: branches.id,
      organisationId: branches.organisationId,
      storeName: organisations.name,
      branchName: branches.name,
      area: branches.area,
      latitude: branches.latitude,
      longitude: branches.longitude,
      openingHours: branches.openingHours,
      status: branches.status,
      skipaEnabled: branches.skipaEnabled,
      organisationStatus: organisations.status,
    })
    .from(branches)
    .innerJoin(organisations, eq(organisations.id, branches.organisationId))
    .where(and(...conditions))
    .orderBy(asc(organisations.name), asc(branches.name))
    .limit(limit);
}

export function isDiscoverable(row: { status: string; organisationStatus: string }) {
  return (
    DISCOVERABLE_BRANCH.includes(row.status) && DISCOVERABLE_ORG.includes(row.organisationStatus)
  );
}

/** The entrance QR a shopper scanned (SH-01). */
export async function qrByCode(tx: Tx, code: string) {
  const [row] = await tx
    .select({
      id: qrCodes.id,
      branchId: qrCodes.branchId,
      organisationId: qrCodes.organisationId,
      active: qrCodes.active,
    })
    .from(qrCodes)
    .where(eq(qrCodes.code, code));
  return row;
}
