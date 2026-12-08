// Only this file touches the tenancy tables (organisations, branches, branch_settings, qr_codes,
// feature_flags, platform_settings, onboarding_steps, and the published branding a branch shows).
// The super admin's store list and checklist also read (never write) other modules' tables.
import { and, asc, count, desc, eq, ilike, inArray, like, or, sql } from 'drizzle-orm';

import {
  auditLogInAudit,
  branches,
  branchSettings,
  brandingVersions,
  featureFlags,
  organisations,
  platformSettings,
  onboardingSteps,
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

/** The store's own name, shown with Skipa's colours until it publishes branding (BR-07). */
export async function organisationNameOf(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({ name: organisations.name })
    .from(organisations)
    .where(eq(organisations.id, organisationId));
  return row?.name;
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

type NumericSetting = {
  [K in keyof typeof settingsColumns]: (typeof settingsColumns)[K]['_']['data'] extends number
    ? K
    : never;
}[keyof typeof settingsColumns];

/**
 * The super admin's defaults for new branches (gap 99): the numeric branch settings in the
 * platform's `defaults`, and the random check rate (kept on the branch). Other keys are ignored.
 */
export async function branchDefaults(tx: Tx) {
  const [row] = await platformSettingsFor(tx, ['defaults']);
  const value = row?.value;
  const settings: Partial<Record<NumericSetting, number>> = {};
  let randomCheckRatePct: number | undefined;
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return { settings, randomCheckRatePct };
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v !== 'number' || !Number.isInteger(v)) continue;
    if (key === 'randomCheckRatePct') randomCheckRatePct = v;
    else if (key in settingsColumns && typeof v === 'number') settings[key as NumericSetting] = v;
  }
  return { settings, randomCheckRatePct };
}

/**
 * A branch's settings; a branch without a row gets one with the platform's defaults (gap 99),
 * else the schema's.
 */
export async function branchSettingsFor(
  tx: Tx,
  branchId: string,
  organisationId: string,
  lock = false,
): Promise<SettingsRow> {
  const [exists] = await tx
    .select({ id: branchSettings.branchId })
    .from(branchSettings)
    .where(eq(branchSettings.branchId, branchId));
  if (!exists) {
    const { settings } = await branchDefaults(tx);
    await tx
      .insert(branchSettings)
      .values({ branchId, organisationId, ...settings })
      .onConflictDoNothing();
  }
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

// ---- super admin: stores (PRD 11.1, SA-09, PY-12) -------------------------------------------------

export interface OrganisationRow {
  id: string;
  name: string;
  legalName: string;
  status: 'onboarding' | 'pilot' | 'live' | 'paused' | 'ended';
  plan: 'pilot' | 'paid';
  pilotEndsOn: string | null;
  platformFeeBps: number;
  paystackSubaccountCode: string | null;
  posMode: 'api' | 'file' | null;
  posConnector: string | null;
  branches: number;
  syncHealth: string | null;
  sales30dKobo: number;
  headOfficeEmail: string | null;
  agreementSignedOn: string | null;
  city: string | null;
  branchesLive: number;
  branchesOnboarding: number;
  syncFailures24h: number;
  targetGoLiveOn: string | null;
  itContactName: string | null;
  itContactEmail: string | null;
  itContactPhone: string | null;
  skipaLeadUserId: string | null;
  skipaLeadName: string | null;
}

type RawOrganisation = {
  id: string;
  name: string;
  legal_name: string;
  status: OrganisationRow['status'];
  plan: OrganisationRow['plan'];
  pilot_ends_on: string | null;
  platform_fee_bps: number;
  paystack_subaccount_code: string | null;
  pos_mode: OrganisationRow['posMode'];
  pos_connector_key: string | null;
  branches: number;
  sync_health: string | null;
  sales_30d: string;
  head_office_email: string | null;
  agreement_signed_on: string | null;
  city: string | null;
  branches_live: number;
  branches_onboarding: number;
  sync_failures_24h: number;
  target_go_live_on: string | null;
  it_contact_name: string | null;
  it_contact_email: string | null;
  it_contact_phone: string | null;
  skipa_lead_user_id: string | null;
  skipa_lead_name: string | null;
};

const organisationSelect = (since: Date) => sql`
  SELECT o.id, o.name, o.legal_name, o.status, o.plan, o.pilot_ends_on::text AS pilot_ends_on,
         o.platform_fee_bps, o.paystack_subaccount_code, o.pos_mode, o.pos_connector_key,
         o.head_office_email::text AS head_office_email,
         o.agreement_signed_on::text AS agreement_signed_on,
         (SELECT count(*)::int FROM branches b WHERE b.organisation_id = o.id) AS branches,
         (SELECT count(*)::int FROM branches b WHERE b.organisation_id = o.id
             AND b.status = 'live') AS branches_live,
         (SELECT count(*)::int FROM branches b WHERE b.organisation_id = o.id
             AND b.status = 'onboarding') AS branches_onboarding,
         (SELECT b.city FROM branches b WHERE b.organisation_id = o.id
           GROUP BY b.city ORDER BY count(*) DESC, b.city LIMIT 1) AS city,
         -- The last 24 hours: since is 30 days back, so since + 29 days is a day ago.
         ((SELECT count(*)::int FROM pos_sync_runs r WHERE r.organisation_id = o.id
             AND r.status = 'failed'
             AND r.started_at >= ${since.toISOString()}::timestamptz + interval '29 days')
          + (SELECT count(*)::int FROM pos_postings p WHERE p.organisation_id = o.id
             AND p.status IN ('failed', 'dead')
             AND p.updated_at >= ${since.toISOString()}::timestamptz + interval '29 days'))
           AS sync_failures_24h,
         o.target_go_live_on::text AS target_go_live_on, o.it_contact_name,
         o.it_contact_email::text AS it_contact_email, o.it_contact_phone, o.skipa_lead_user_id,
         (SELECT u.name FROM users u WHERE u.id = o.skipa_lead_user_id) AS skipa_lead_name,
         (SELECT c.status FROM pos_connections c WHERE c.organisation_id = o.id) AS sync_health,
         (SELECT coalesce(sum(x.total_kobo), 0) FROM orders x
           WHERE x.organisation_id = o.id AND x.paid_at >= ${since.toISOString()}::timestamptz
             AND x.status NOT IN ('created', 'pending', 'failed')) AS sales_30d
    FROM organisations o`;

const organisationOut = (r: RawOrganisation): OrganisationRow => ({
  id: r.id,
  name: r.name,
  legalName: r.legal_name,
  status: r.status,
  plan: r.plan,
  pilotEndsOn: r.pilot_ends_on,
  platformFeeBps: r.platform_fee_bps,
  paystackSubaccountCode: r.paystack_subaccount_code,
  posMode: r.pos_mode,
  posConnector: r.pos_connector_key,
  branches: r.branches,
  syncHealth: r.sync_health,
  sales30dKobo: Number(r.sales_30d),
  headOfficeEmail: r.head_office_email,
  agreementSignedOn: r.agreement_signed_on,
  city: r.city,
  branchesLive: r.branches_live,
  branchesOnboarding: r.branches_onboarding,
  syncFailures24h: r.sync_failures_24h,
  targetGoLiveOn: r.target_go_live_on,
  itContactName: r.it_contact_name,
  itContactEmail: r.it_contact_email,
  itContactPhone: r.it_contact_phone,
  skipaLeadUserId: r.skipa_lead_user_id,
  skipaLeadName: r.skipa_lead_name,
});

export async function listOrganisations(
  tx: Tx,
  filter: {
    q: string | null;
    status: string | null;
    before: string | null;
    limit: number;
    since: Date;
  },
) {
  const like = filter.q === null ? null : `%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const result = await tx.execute<RawOrganisation>(sql`
    ${organisationSelect(filter.since)}
     WHERE (${like}::text IS NULL OR o.name ILIKE ${like} OR o.legal_name ILIKE ${like})
       AND (${filter.status}::text IS NULL OR o.status = ${filter.status})
       AND (${filter.before}::uuid IS NULL OR o.id < ${filter.before}::uuid)
     ORDER BY o.id DESC
     LIMIT ${filter.limit}`);
  return result.rows.map(organisationOut);
}

export async function organisationById(tx: Tx, id: string, since: Date, lock = false) {
  if (lock) await tx.execute(sql`SELECT 1 FROM organisations WHERE id = ${id} FOR UPDATE`);
  const result = await tx.execute<RawOrganisation>(
    sql`${organisationSelect(since)} WHERE o.id = ${id}`,
  );
  const r = result.rows[0];
  return r ? organisationOut(r) : undefined;
}

export async function insertOrganisation(
  tx: Tx,
  row: {
    name: string;
    legalName: string;
    plan: 'pilot' | 'paid';
    pilotEndsOn: string | null;
    platformFeeBps: number;
    headOfficeEmail: string;
  },
) {
  const [created] = await tx
    .insert(organisations)
    .values({ ...row, status: 'onboarding' })
    .returning({ id: organisations.id });
  if (!created) throw new Error('organisation insert returned no row');
  return created.id;
}

export async function updateOrganisation(
  tx: Tx,
  id: string,
  set: Partial<{
    name: string;
    status: string;
    plan: 'pilot' | 'paid';
    pilotEndsOn: string | null;
    platformFeeBps: number;
    paystackSubaccountCode: string;
    paystackSubaccountStatus: 'active';
    settlementBankName: string | null;
    settlementAccountLast4: string;
    posMode: 'api' | 'file';
    posConnectorKey: string;
    agreementSignedOn: string;
    endedAt: Date;
    targetGoLiveOn: string | null;
    itContactName: string | null;
    itContactEmail: string | null;
    itContactPhone: string | null;
    skipaLeadUserId: string | null;
  }>,
) {
  await tx.update(organisations).set(set).where(eq(organisations.id, id));
}

/** What Skipa can see for itself about an organisation's onboarding. */
export async function onboardingFacts(tx: Tx, organisationId: string) {
  const result = await tx.execute<{
    plan: string;
    agreement_signed_on: string | null;
    subaccount: string;
    subaccount_code: string | null;
    bank_name: string | null;
    pos_status: string | null;
    pos_connector: string | null;
    pos_mode: string | null;
    departments: number;
    branches: number;
    products: number;
    missing_weights: number;
    staff: number;
    qr_printed: number;
    qr_codes: number;
    baselines: number;
  }>(sql`
    SELECT o.plan, o.agreement_signed_on::text AS agreement_signed_on,
           o.paystack_subaccount_status AS subaccount,
           o.paystack_subaccount_code AS subaccount_code, o.settlement_bank_name AS bank_name,
           (SELECT status FROM pos_connections WHERE organisation_id = o.id) AS pos_status,
           (SELECT connector_key FROM pos_connections WHERE organisation_id = o.id) AS pos_connector,
           (SELECT mode FROM pos_connections WHERE organisation_id = o.id) AS pos_mode,
           (SELECT count(DISTINCT pos_department)::int FROM products WHERE organisation_id = o.id
              AND pos_department IS NOT NULL AND category_id IS NOT NULL) AS departments,
           (SELECT count(*)::int FROM qr_codes WHERE organisation_id = o.id) AS qr_codes,
           (SELECT count(*)::int FROM branches WHERE organisation_id = o.id) AS branches,
           (SELECT count(*)::int FROM products WHERE organisation_id = o.id) AS products,
           (SELECT count(*)::int FROM products WHERE organisation_id = o.id AND weight_grams IS NULL)
             AS missing_weights,
           (SELECT count(*)::int FROM users WHERE organisation_id = o.id
              AND role IN ('store_manager', 'exit_checker') AND status IN ('pending', 'active')) AS staff,
           (SELECT count(*)::int FROM qr_codes WHERE organisation_id = o.id
              AND signs_printed > 0) AS qr_printed,
           (SELECT count(*)::int FROM loss_baselines WHERE organisation_id = o.id) AS baselines
      FROM organisations o WHERE o.id = ${organisationId}`);
  const r = result.rows[0];
  return r
    ? {
        plan: r.plan,
        agreementSigned: r.agreement_signed_on !== null,
        subaccountActive: r.subaccount === 'active',
        posLive: r.pos_status === 'live',
        catalogueImported: r.products > 0,
        weightsComplete: r.products > 0 && r.missing_weights === 0,
        staffInvited: r.staff > 0,
        qrPrinted: r.qr_printed > 0,
        baselinesCollected: r.baselines > 0,
        counts: {
          subaccountCode: r.subaccount_code,
          bankName: r.bank_name,
          posStatus: r.pos_status,
          posConnector: r.pos_connector,
          posMode: r.pos_mode,
          products: r.products,
          departments: r.departments,
          missingWeights: r.missing_weights,
          staff: r.staff,
          qrPrinted: r.qr_printed,
          qrCodes: r.qr_codes,
          baselines: r.baselines,
          branches: r.branches,
        },
      }
    : undefined;
}

export async function onboardingRows(tx: Tx, organisationId: string) {
  return tx
    .select({
      stepKey: onboardingSteps.stepKey,
      status: onboardingSteps.status,
      note: onboardingSteps.note,
      completedAt: onboardingSteps.completedAt,
    })
    .from(onboardingSteps)
    .where(eq(onboardingSteps.organisationId, organisationId));
}

export async function saveOnboardingStep(
  tx: Tx,
  row: {
    organisationId: string;
    stepKey: string;
    status: 'done' | 'todo' | 'not_applicable';
    note: string | null;
    by: string;
    now: Date;
  },
) {
  const values = {
    organisationId: row.organisationId,
    stepKey: row.stepKey,
    status: row.status,
    note: row.note,
    completedAt: row.status === 'done' ? row.now : null,
    updatedBy: row.by,
    updatedAt: row.now,
  };
  await tx
    .insert(onboardingSteps)
    .values(values)
    .onConflictDoUpdate({
      target: [onboardingSteps.organisationId, onboardingSteps.stepKey],
      set: values,
    });
}

export async function insertBranch(
  tx: Tx,
  row: {
    organisationId: string;
    code: string;
    name: string;
    addressLine: string;
    area: string;
    city: string;
    latitude: string | null;
    longitude: string | null;
    phone: string | null;
    openingHours: unknown;
  },
) {
  const { randomCheckRatePct } = await branchDefaults(tx);
  const [created] = await tx
    .insert(branches)
    .values({ ...row, ...(randomCheckRatePct !== undefined && { randomCheckRatePct }) })
    .onConflictDoNothing()
    .returning({ id: branches.id });
  return created?.id ?? null;
}

// ---- super admin: flags and settings (SA-04, CS-06) -----------------------------------------------

export async function listFeatureFlags(tx: Tx) {
  return tx
    .select({
      key: featureFlags.key,
      description: featureFlags.description,
      enabled: featureFlags.enabled,
      rollout: featureFlags.rollout,
      updatedAt: featureFlags.updatedAt,
      updatedByName: sql<
        string | null
      >`(SELECT u.name FROM users u WHERE u.id = ${featureFlags.updatedBy})`,
    })
    .from(featureFlags)
    .orderBy(asc(featureFlags.key));
}

export async function lockFeatureFlag(tx: Tx, key: string) {
  const [row] = await tx
    .select({
      key: featureFlags.key,
      description: featureFlags.description,
      enabled: featureFlags.enabled,
      rollout: featureFlags.rollout,
      updatedAt: featureFlags.updatedAt,
      updatedByName: sql<
        string | null
      >`(SELECT u.name FROM users u WHERE u.id = ${featureFlags.updatedBy})`,
    })
    .from(featureFlags)
    .where(eq(featureFlags.key, key))
    .for('update');
  return row;
}

export async function updateFeatureFlag(
  tx: Tx,
  key: string,
  set: { enabled: boolean; rollout: unknown; by: string; now: Date },
) {
  await tx
    .update(featureFlags)
    .set({ enabled: set.enabled, rollout: set.rollout, updatedBy: set.by, updatedAt: set.now })
    .where(eq(featureFlags.key, key));
}

export async function platformSettingsFor(tx: Tx, keys: readonly string[]) {
  return tx
    .select({ key: platformSettings.key, value: platformSettings.value })
    .from(platformSettings)
    .where(inArray(platformSettings.key, [...keys]));
}

/** An audit entry with no organisation or branch (platform changes). */
export async function insertPlatformAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string | null;
    action: string;
    targetType: string;
    targetId: string | null;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
  },
) {
  await tx
    .insert(auditLogInAudit)
    .values({ actorType: 'user', branchId: null, ipHash: null, ...row });
}

/** Finished payment attempts at a branch since `since`, by channel (PY-11 settings figures). */
export async function paymentChannelCounts(tx: Tx, branchId: string, since: Date) {
  const result = await tx.execute<{ channel: string; finished: number; paid: number }>(sql`
    SELECT p.channel_requested AS channel,
           count(*) FILTER (WHERE p.status IN ('success', 'failed', 'abandoned'))::int AS finished,
           count(*) FILTER (WHERE p.status = 'success')::int AS paid
      FROM payment_attempts p JOIN orders o ON o.id = p.order_id
     WHERE o.branch_id = ${branchId}::uuid AND p.created_at >= ${since.toISOString()}::timestamptz
     GROUP BY p.channel_requested`);
  return result.rows;
}

/** A store's branches for the super admin (frontend gap 77). */
export async function adminBranches(tx: Tx, organisationId: string) {
  const result = await tx.execute<{
    id: string;
    code: string;
    name: string;
    area: string;
    city: string;
    status: string;
    skipa_enabled: boolean;
    switched_off_at: string | null;
    switched_off_reason: string | null;
  }>(sql`
    SELECT b.id, b.code, b.name, b.area, b.city, b.status, b.skipa_enabled,
           to_char(b.switched_off_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
             AS switched_off_at,
           b.switched_off_reason
      FROM branches b WHERE b.organisation_id = ${organisationId} ORDER BY b.name`);
  return result.rows;
}

/** The platform switch's last change, with who made it (frontend gap 76). */
export async function platformSwitchRow(tx: Tx, key: string) {
  const result = await tx.execute<{ value: unknown; updated_at: Date | string; by: string | null }>(
    sql`SELECT s.value, s.updated_at, u.name AS by
          FROM platform_settings s LEFT JOIN users u ON u.id = s.updated_by
         WHERE s.key = ${key}`,
  );
  return result.rows[0];
}

/** Who to talk to at the store and how its POS test went, for the onboarding page (gap 79). */
export async function onboardingContext(tx: Tx, organisationId: string) {
  const result = await tx.execute<{
    ho_name: string | null;
    ho_email: string | null;
    sync_status: string | null;
    sync_at: string | null;
    sync_error: string | null;
    products_seen: number | null;
    first_posted_at: string | null;
  }>(sql`
    SELECT u.name AS ho_name, u.email::text AS ho_email,
           r.status AS sync_status, r.sync_at, r.error_code AS sync_error, r.products_seen,
           (SELECT to_char(min(p.posted_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              FROM pos_postings p WHERE p.organisation_id = ${organisationId}
               AND p.status IN ('posted', 'exported', 'confirmed')) AS first_posted_at
      FROM (SELECT 1) one
      LEFT JOIN LATERAL (
        SELECT name, email FROM users
         WHERE organisation_id = ${organisationId} AND role = 'head_office_admin'
           AND status IN ('active', 'pending')
         ORDER BY created_at LIMIT 1) u ON true
      LEFT JOIN LATERAL (
        SELECT status, error_code, products_seen,
               to_char(coalesce(finished_at, started_at) AT TIME ZONE 'UTC',
                       'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS sync_at
          FROM pos_sync_runs WHERE organisation_id = ${organisationId}
         ORDER BY started_at DESC LIMIT 1) r ON true`);
  return result.rows[0];
}

/** A Skipa team member who can lead a store's onboarding, or undefined. */
export async function skipaTeamMember(tx: Tx, userId: string) {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT id FROM users WHERE id = ${userId} AND organisation_id IS NULL
       AND role IN ('super_admin', 'support_agent') AND status = 'active'`);
  return result.rows[0];
}
