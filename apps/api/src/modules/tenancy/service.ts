// Tenancy (AD §6.1): branch settings (CS-06), switching Skipa off and on at a branch (SD-03),
// entrance QR codes and their printable signs (SH-01, SD-08), the public store page a branch
// shows, and feature flags (SA-04). Store routes run as skipa_app scoped to the caller's
// organisation, so RLS backs every branch check here.
import { createHash } from 'node:crypto';

import { hasPermission } from '@skipa/domain/rbac';
import { openingToday } from '@skipa/domain/time';
import {
  permissionsForChange,
  validateSettings,
  type SettingKey,
  type SettingValues,
} from '@skipa/domain/settings';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { ServerAnalytics } from '../analytics/service.ts';
import * as repo from './repo.ts';
import { renderQrSign, SIGN_TEXT, type SignInput } from './sign.ts';

const DAY = 86_400_000;

/** Skipa's own look, used until a store publishes branding (BR-07). From tokens.css v1.1. */
export const SKIPA_BRAND = {
  displayName: 'Skipa',
  logoSquareUrl: null,
  logoWideUrl: null,
  coverUrl: null,
  primary: '#23336B',
  primaryHover: '#1E2C5C',
  primaryPressed: '#19254D',
  onPrimary: '#FFFFFF',
  primaryText: '#23336B',
  primarySubtle: '#E9EBF0',
  accent: '#E8A317',
  onAccent: '#23190F',
  accentSubtle: '#FDF6E8',
} as const;

export type BrandTokens = Record<string, unknown> & {
  displayName: string;
  primary: string;
  onPrimary: string;
  primaryText: string;
  accent: string;
  onAccent: string;
};

export interface ActorContext {
  actor: StaffIdentity;
  ip: string;
}

export interface TenancyDeps {
  db: Database;
  crypto: PiiCrypto;
  analytics: ServerAnalytics;
  shopperAppUrl: string;
  /** Public base URL of brand images on R2 (optional until R2 is set up). */
  assetsBaseUrl?: string | undefined;
  now?: () => Date;
}

/** Feature flag rollout (feature_flags.rollout): lists of ids, or a percentage of subjects. */
export interface Rollout {
  organisationIds?: string[];
  branchIds?: string[];
  percent?: number;
}

/**
 * Whether a flag applies. An enabled flag with no targets applies everywhere; with targets it
 * applies to listed organisations or branches, or to a stable `percent` of subjects.
 */
export function flagApplies(
  enabled: boolean,
  rollout: Rollout,
  key: string,
  target: { organisationId?: string | null; branchId?: string | null; subjectId?: string | null },
): boolean {
  if (!enabled) return false;
  const orgs = rollout.organisationIds ?? [];
  const branchIds = rollout.branchIds ?? [];
  const percent = rollout.percent ?? 0;
  if (orgs.length === 0 && branchIds.length === 0 && percent === 0) return true;
  const { organisationId, branchId, subjectId } = target;
  if (typeof organisationId === 'string' && orgs.includes(organisationId)) return true;
  if (typeof branchId === 'string' && branchIds.includes(branchId)) return true;
  if (percent > 0 && typeof subjectId === 'string') {
    const bucket =
      createHash('sha256').update(`${key}:${subjectId}`).digest().readUInt16BE(0) % 100;
    return bucket < percent;
  }
  return false;
}

/** QR code for a location label: QR-<branch>-<3 letters>-<nn>, e.g. QR-LK-ENT-01. */
export function qrCodePrefix(branchCode: string, locationLabel: string): string {
  const words = locationLabel.toUpperCase().match(/[A-Z]+/g) ?? [];
  const longest = words.reduce((a, b) => (b.length > a.length ? b : a), '');
  return `QR-${branchCode}-${longest.slice(0, 3).padEnd(3, 'X')}-`;
}

export class TenancyService {
  private readonly deps: TenancyDeps;
  private readonly now: () => Date;

  constructor(deps: TenancyDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  private organisationOf(actor: StaffIdentity): string {
    if (actor.organisationId === null)
      throw new AppError('AUTH-005', { message: 'store routes need an organisation' });
    return actor.organisationId;
  }

  private scoped<T>(actor: StaffIdentity, fn: (tx: Tx, organisationId: string) => Promise<T>) {
    const organisationId = this.organisationOf(actor);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, (tx) =>
      fn(tx, organisationId),
    );
  }

  /** The branch, if the actor may work on it: head office any branch of the organisation, others their own. */
  private async branchFor(tx: Tx, actor: StaffIdentity, organisationId: string, branchId: string) {
    const branch = await repo.lockBranch(tx, branchId);
    const allowed =
      branch !== undefined &&
      branch.organisationId === organisationId &&
      (actor.role === 'head_office_admin' || actor.branchIds.includes(branchId));
    if (!branch || !allowed)
      throw new AppError('AUTH-005', { message: 'no access to this branch' });
    return branch;
  }

  private async audit(
    tx: Tx,
    context: ActorContext,
    organisationId: string,
    branchId: string,
    action: string,
    target: { type: string; id: string },
    before: unknown,
    after: unknown,
    reason: string | null,
  ) {
    await repo.insertAudit(tx, {
      actorId: context.actor.id,
      actorRole: context.actor.role,
      organisationId,
      branchId,
      action,
      targetType: target.type,
      targetId: target.id,
      before,
      after,
      reason,
      requestId: currentRequestId() ?? null,
      ipHash: this.deps.crypto.lookupKey('ip', context.ip),
    });
  }

  // ---- settings (CS-06, EX-11, PY-11) ----------------------------------------------------------

  private toSettings(row: repo.SettingsRow, randomCheckRatePct: number): SettingValues {
    return { ...row, randomCheckRatePct };
  }

  async settings(actor: StaffIdentity, branchId: string): Promise<SettingValues> {
    return this.scoped(actor, async (tx, organisationId) => {
      const branch = await this.branchFor(tx, actor, organisationId, branchId);
      return this.toSettings(
        await repo.branchSettingsFor(tx, branchId, organisationId),
        branch.randomCheckRatePct,
      );
    });
  }

  /** GET /v1/store/branches/{branchId}/payment-channels: the last 7 days (PY-11). */
  async paymentChannels(actor: StaffIdentity, branchId: string) {
    const since = new Date(this.now().getTime() - 7 * 86_400_000);
    const rows = await this.scoped(actor, async (tx, organisationId) => {
      await this.branchFor(tx, actor, organisationId, branchId);
      return repo.paymentChannelCounts(tx, branchId, since);
    });
    const totalPaid = rows.reduce((sum, r) => sum + r.paid, 0);
    const channels = (['card', 'bank_transfer', 'ussd'] as const).map((channel) => {
      const r = rows.find((x) => x.channel === channel);
      const finished = r?.finished ?? 0;
      const paid = r?.paid ?? 0;
      return {
        channel,
        attempts: finished,
        successPct: finished === 0 ? null : Math.round((paid * 100) / finished),
        sharePct: totalPaid === 0 ? 0 : Math.round((paid * 100) / totalPaid),
      };
    });
    return { from: since.toISOString(), channels };
  }

  async updateSettings(
    context: ActorContext,
    branchId: string,
    input: { settings: Partial<SettingValues>; reason: string },
  ): Promise<SettingValues> {
    const { actor } = context;
    const reason = input.reason.trim();
    if (reason.length < 3)
      throw new AppError('SYS-400', {
        message: 'give a reason for the change',
        details: { field: 'reason', reason: 'required' },
      });
    const missing = permissionsForChange(input.settings).filter(
      (p) => !hasPermission(actor.role, p),
    );
    if (missing.length > 0)
      throw new AppError('AUTH-005', { message: `missing permission ${missing.join(', ')}` });

    const now = this.now();
    return this.scoped(actor, async (tx, organisationId) => {
      const branch = await this.branchFor(tx, actor, organisationId, branchId);
      const row = await repo.branchSettingsFor(tx, branchId, organisationId, true);
      const current = this.toSettings(row, branch.randomCheckRatePct);
      const result = { ...current, ...input.settings };
      const problems = validateSettings(input.settings, result);
      if (problems.length > 0)
        throw new AppError('SYS-400', {
          message: `invalid settings: ${problems.map((p) => p.field).join(', ')}`,
          details: { problems },
        });

      // Only what actually changes is written and logged.
      const before: Partial<SettingValues> = {};
      const after: Partial<SettingValues> = {};
      for (const key of Object.keys(input.settings) as SettingKey[]) {
        if (current[key] !== result[key]) {
          (before as Record<string, unknown>)[key] = current[key];
          (after as Record<string, unknown>)[key] = result[key];
        }
      }
      if (Object.keys(after).length === 0) return current;

      const { randomCheckRatePct, ...columns } = after;
      if (Object.keys(columns).length > 0)
        await repo.updateBranchSettings(tx, branchId, columns, actor.id, now);
      if (randomCheckRatePct !== undefined) {
        await repo.setRandomCheckRate(tx, branchId, randomCheckRatePct, now);
        await this.deps.analytics.track(
          tx,
          'random_check_rate_changed',
          { app: 'store', userId: actor.id, organisationId, branchId },
          { old_rate: current.randomCheckRatePct, new_rate: randomCheckRatePct },
        );
      }
      await this.audit(
        tx,
        context,
        organisationId,
        branchId,
        'settings.update',
        { type: 'branch', id: branchId },
        before,
        after,
        reason,
      );
      return result;
    });
  }

  // ---- switch off / on (SD-03) -------------------------------------------------------------------

  async switchBranch(context: ActorContext, branchId: string, on: boolean, reason: string) {
    const { actor } = context;
    if (!hasPermission(actor.role, 'branch.switch'))
      throw new AppError('AUTH-005', { message: 'missing permission branch.switch' });
    const now = this.now();
    return this.scoped(actor, async (tx, organisationId) => {
      const branch = await this.branchFor(tx, actor, organisationId, branchId);
      // Already in the asked state: nothing changes and nothing is logged.
      if (branch.skipaEnabled !== on) {
        await repo.switchBranch(tx, branchId, on, actor.id, reason.trim(), now);
        await this.audit(
          tx,
          context,
          organisationId,
          branchId,
          on ? 'branch.switch_on' : 'branch.switch_off',
          { type: 'branch', id: branchId },
          { skipaEnabled: branch.skipaEnabled },
          { skipaEnabled: on },
          reason.trim(),
        );
        // The reason is free text a person typed, so it stays out of analytics (AN-06).
        await this.deps.analytics.track(
          tx,
          on ? 'branch_switched_on' : 'branch_switched_off',
          { app: 'store', userId: actor.id, organisationId, branchId },
          { by_role: actor.role },
        );
      }
      return this.publicPageIn(tx, branchId);
    });
  }

  // ---- public store page (BranchPublic) -----------------------------------------------------------

  async publicPage(branchId: string) {
    return this.deps.db.withPlatformTx((tx) => this.publicPageIn(tx, branchId));
  }

  private assetUrl(key: string | null): string | null {
    if (key === null || this.deps.assetsBaseUrl === undefined) return null;
    return `${this.deps.assetsBaseUrl.replace(/\/$/, '')}/${key}`;
  }

  /**
   * The store's published brand, or Skipa's colours with the store's name (`storeName` when the
   * caller has it, e.g. on a receipt).
   */
  async brandFor(tx: Tx, organisationId: string, storeName?: string): Promise<BrandTokens> {
    const published = await repo.publishedBranding(tx, organisationId);
    if (!published) {
      // Skipa's colours with the store's own name (BR-07; also after a reset, BR-09).
      const name = storeName ?? (await repo.organisationNameOf(tx, organisationId));
      return { ...SKIPA_BRAND, ...(name !== undefined && { displayName: name }) };
    }
    const derived = published.derivedTokens as Record<string, unknown>;
    return {
      ...SKIPA_BRAND,
      ...derived,
      displayName: published.displayName,
      logoSquareUrl: this.assetUrl(published.logoSquareKey),
      logoWideUrl: this.assetUrl(published.logoWideKey),
      coverUrl: this.assetUrl(published.coverKey),
      primary: published.primaryColor,
      accent: published.accentColor,
      ...(published.welcomeMessage !== null && { welcomeMessage: published.welcomeMessage }),
      ...(published.receiptHeader !== null && { receiptHeader: published.receiptHeader }),
      ...(published.receiptFooter !== null && { receiptFooter: published.receiptFooter }),
      socialLinks: published.socialLinks,
    };
  }

  private async publicPageIn(tx: Tx, branchId: string) {
    const row = await repo.branchPublic(tx, branchId);
    if (!row) throw new AppError('SYS-404', { message: 'no such branch' });
    const brand = await this.brandFor(tx, row.organisationId);
    const on =
      row.skipaEnabled &&
      row.status === 'live' &&
      row.organisationStatus !== 'ended' &&
      (await this.platformOnIn(tx));
    const payments = await this.paymentsAvailableIn(tx);
    return {
      branchId: row.branchId,
      organisationId: row.organisationId,
      storeName: row.storeName,
      branchName: row.branchName,
      area: row.area,
      address: `${row.addressLine}, ${row.area}, ${row.city}`,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      openingHours: row.openingHours as Record<string, unknown>,
      // NF-05: Skipa is on but Paystack is not confirming payments → "pay at the till".
      skipaStatus: !on
        ? ('off' as const)
        : payments
          ? ('on' as const)
          : ('payments_unavailable' as const),
      brand: {
        ...brand,
        ...(row.welcomeMessageOverride !== null && { welcomeMessage: row.welcomeMessageOverride }),
      },
      ...(row.serviceDeskNote !== null && { serviceDesk: row.serviceDeskNote }),
      ...(row.phone !== null && { phone: row.phone }),
    };
  }

  // ---- discovery and check-in terms (SH-01, SH-26) ------------------------------------------------

  /** Store search: by store name, branch name, area or city; distance is worked out on the phone. */
  async searchStores(q: string | undefined, limit = 20) {
    if ((q?.length ?? 0) > 100)
      throw new AppError('SYS-400', {
        message: 'search text is too long',
        details: { field: 'q', reason: 'too_long' },
      });
    const take = Math.min(Math.max(Math.trunc(limit), 1), 50);
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.searchBranches(tx, q, take);
      const platformOn = await this.platformOnIn(tx);
      const out = [];
      for (const row of rows) {
        const brand = await this.brandFor(tx, row.organisationId);
        const hours = openingToday(row.openingHours, now);
        out.push({
          branchId: row.branchId,
          organisationId: row.organisationId,
          storeName: row.storeName,
          branchName: row.branchName,
          area: row.area,
          latitude: row.latitude === null ? null : Number(row.latitude),
          longitude: row.longitude === null ? null : Number(row.longitude),
          openNow: hours.openNow,
          openingHoursToday: hours.today,
          // The search result's contract has only on/off; "pay at the till" (NF-05) shows on the
          // store page and at check-in.
          skipaStatus:
            platformOn && row.skipaEnabled && row.status === 'live'
              ? ('on' as const)
              : ('off' as const),
          logoUrl: brand.logoSquareUrl ?? null,
        });
      }
      return out;
    });
  }

  /** GET /v1/branches/{id}: the store page, for branches shoppers may find. */
  async discoverBranch(branchId: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.branchPublic(tx, branchId);
      if (!row || !repo.isDiscoverable(row))
        throw new AppError('SYS-404', { message: 'no such store' });
      return this.publicPageIn(tx, branchId);
    });
  }

  /** Whether shoppers can use Skipa at the branch right now (cheap: no branding). */
  async skipaOn(branchId: string): Promise<boolean> {
    return this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.branchPublic(tx, branchId);
      return (
        row !== undefined &&
        row.skipaEnabled &&
        row.status === 'live' &&
        row.organisationStatus !== 'ended' &&
        (await this.platformOnIn(tx))
      );
    });
  }

  /** The entrance QR behind a check-in; undefined when no such code exists. */
  async qrForCheckIn(code: string) {
    return this.deps.db.withPlatformTx((tx) => repo.qrByCode(tx, code));
  }

  /** What a shopping session needs from the branch settings (CS-06, CART-004, PY-11, SH-03). */
  async sessionTerms(branchId: string, organisationId: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const s = await repo.branchSettingsFor(tx, branchId, organisationId);
      const channels: ('card' | 'bank_transfer' | 'ussd')[] = [];
      if (s.channelCardEnabled) channels.push('card');
      if (s.channelTransferEnabled) channels.push('bank_transfer');
      if (s.channelUssdEnabled) channels.push('ussd');
      return {
        maxValueKobo: s.cartMaxValueKobo,
        maxItems: s.cartMaxItems,
        paymentChannels: channels,
        exitWindowMinutes: s.exitWindowMinutes,
        sessionTimeoutMinutes: s.sessionTimeoutMinutes,
      };
    });
  }

  /**
   * What an order and its payment need (PY-11, PY-12, CS-07): the branch code for order numbers,
   * the store's Paystack subaccount, and Skipa's fee, which is 0 while the store is on the pilot
   * plan whatever its configured rate.
   */
  async paymentTerms(branchId: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const account = await repo.paymentAccount(tx, branchId);
      if (!account) throw new AppError('SYS-404', { message: 'no such branch' });
      const s = await repo.branchSettingsFor(tx, branchId, account.organisationId);
      return {
        organisationId: account.organisationId,
        branchCode: account.branchCode,
        feeBps: account.plan === 'paid' ? account.platformFeeBps : 0,
        subaccountCode:
          account.subaccountStatus === 'active' ? account.subaccountCode : (null as string | null),
        maxValueKobo: s.cartMaxValueKobo,
        maxItems: s.cartMaxItems,
        channels: {
          card: s.channelCardEnabled,
          bank_transfer: s.channelTransferEnabled,
          ussd: s.channelUssdEnabled,
        },
      };
    });
  }

  // ---- platform settings and payment availability (NF-05) -------------------------------------

  /** The Paystack availability breaker's state is a platform setting; payments owns its logic. */
  static readonly PAYMENTS_BREAKER = 'paymentsBreaker';
  /** SA-05: the super admin can switch Skipa off everywhere; off until switched on again. */
  static readonly PLATFORM_SWITCH = 'platformSwitch';

  /** False when the super admin switched the whole platform off (SA-05). */
  async platformOnIn(tx: Tx): Promise<boolean> {
    const value = await repo.platformSetting(tx, TenancyService.PLATFORM_SWITCH);
    return !(
      value !== null &&
      typeof value === 'object' &&
      (value as { enabled?: unknown }).enabled === false
    );
  }

  /**
   * The platform switch for the admin overview (gap 76): on or off, since when, why and by whom.
   * Never switched: on, with nothing else.
   */
  async platformSwitchStateIn(tx: Tx) {
    const row = await repo.platformSwitchRow(tx, TenancyService.PLATFORM_SWITCH);
    if (!row) return { on: true, since: null, reason: null, by: null };
    const value = (row.value ?? {}) as { enabled?: unknown; reason?: unknown; at?: unknown };
    const at = typeof value.at === 'string' ? value.at : new Date(row.updated_at).toISOString();
    return {
      on: value.enabled !== false,
      since: at,
      reason: typeof value.reason === 'string' ? value.reason : null,
      by: row.by,
    };
  }

  async platformSettingIn(tx: Tx, key: string, lock = false): Promise<unknown> {
    return repo.platformSetting(tx, key, lock);
  }

  async savePlatformSettingIn(tx: Tx, key: string, value: unknown, by: string | null) {
    await repo.savePlatformSetting(tx, key, value, by, this.now());
  }

  /** False while the breaker is open or a super admin forced payments off. */
  async paymentsAvailableIn(tx: Tx): Promise<boolean> {
    const state = await repo.platformSetting(tx, TenancyService.PAYMENTS_BREAKER);
    return !(
      state !== null &&
      typeof state === 'object' &&
      (state as { available?: unknown }).available === false
    );
  }

  async paymentsAvailable(): Promise<boolean> {
    return this.deps.db.withPlatformTx((tx) => this.paymentsAvailableIn(tx));
  }

  /** The organisation a branch belongs to, or undefined (SSE `branch:<id>` scope checks). */
  async organisationOfBranch(branchId: string): Promise<string | undefined> {
    const row = await this.deps.db.withPlatformTx((tx) => repo.paymentAccount(tx, branchId));
    return row?.organisationId;
  }

  /** Whether the branch is open now by its WAT opening hours (alerts that only matter in hours). */
  async branchOpenNowIn(tx: Tx, branchId: string, now: Date): Promise<boolean> {
    const row = await repo.branchPublic(tx, branchId);
    return row !== undefined && openingToday(row.openingHours, now).openNow;
  }

  /** A branch's name, code and organisation, inside the caller's transaction. */
  async branchIn(tx: Tx, branchId: string) {
    return repo.branchName(tx, branchId);
  }

  /** The branch's public phone number (business contact, not personal data). */
  async branchPhoneIn(tx: Tx, branchId: string) {
    return repo.branchPhone(tx, branchId);
  }

  async branchIdsOfOrganisationIn(tx: Tx, organisationId: string) {
    return repo.branchIdsOf(tx, organisationId);
  }

  /** Another branch of the same organisation by its code (receipt LK-04822 typed at VI). */
  async branchByCodeIn(tx: Tx, organisationId: string, code: string) {
    return repo.branchByCode(tx, organisationId, code);
  }

  /** The branch code (LK) for order and receipt numbers, inside the caller's transaction. */
  async branchCodeIn(tx: Tx, branchId: string): Promise<string> {
    const account = await repo.paymentAccount(tx, branchId);
    if (!account) throw new AppError('SYS-404', { message: 'no such branch' });
    return account.branchCode;
  }

  /**
   * The settings an order is judged by at the moment it is paid (EX-07, SH-23): flag rules, the
   * random check rate and the exit window. Read inside the caller's transaction.
   */
  async exitTermsIn(tx: Tx, branchId: string, organisationId: string) {
    const s = await repo.branchSettingsFor(tx, branchId, organisationId);
    const extras = await repo.exitExtras(tx, branchId);
    if (!extras) throw new AppError('SYS-404', { message: 'no such branch' });
    return {
      rules: {
        extraChecks: s.ruleExtraChecksEnabled,
        priceThreshold: { enabled: s.rulePriceThresholdEnabled, kobo: s.priceThresholdKobo },
        itemCount: { enabled: s.ruleItemCountEnabled, largeBasketItems: s.largeBasketItems },
        basketValue: { enabled: s.ruleBasketValueEnabled, kobo: s.basketValueThresholdKobo },
        previousMismatch: s.rulePreviousMismatchEnabled,
      },
      previousMismatchDays: extras.previousMismatchDays,
      randomRatePct: extras.rate,
      exitWindowMinutes: s.exitWindowMinutes,
      weightToleranceBps: s.weightToleranceBps,
    };
  }

  /** HP-12: minutes a branch has to send the first reply to a support ticket. */
  async supportFirstReplyMinutesIn(tx: Tx, branchId: string, organisationId: string) {
    const s = await repo.branchSettingsFor(tx, branchId, organisationId);
    return s.supportFirstReplyMinutes;
  }

  /** PY-08: refunds above this amount need head office. Read inside the caller's transaction. */
  async refundThresholdIn(tx: Tx, branchId: string, organisationId: string) {
    const s = await repo.branchSettingsFor(tx, branchId, organisationId);
    return s.refundHeadOfficeThresholdKobo;
  }

  // ---- QR codes (SH-01, SD-08) ------------------------------------------------------------------

  async qrCodes(actor: StaffIdentity, branchId: string) {
    const since = new Date(this.now().getTime() - 7 * DAY);
    return this.scoped(actor, async (tx, organisationId) => {
      await this.branchFor(tx, actor, organisationId, branchId);
      const rows = await repo.listQrCodes(tx, branchId, since);
      return rows.map((r) => ({ ...r, lastPrintedAt: r.lastPrintedAt?.toISOString() ?? null }));
    });
  }

  async addQrCode(context: ActorContext, branchId: string, locationLabel: string) {
    const { actor } = context;
    if (!hasPermission(actor.role, 'branch.details.update'))
      throw new AppError('AUTH-005', { message: 'missing permission branch.details.update' });
    const label = locationLabel.trim();
    if (label.length < 2 || label.length > 60)
      throw new AppError('SYS-400', {
        message: 'location label must be 2–60 characters',
        details: { field: 'locationLabel', reason: 'length' },
      });
    return this.scoped(actor, async (tx, organisationId) => {
      const branch = await this.branchFor(tx, actor, organisationId, branchId);
      const prefix = qrCodePrefix(branch.code, label);
      // The branch row lock serialises additions, so the number cannot be taken twice.
      const next = (await repo.countQrCodesWithPrefix(tx, prefix)) + 1;
      if (next > 99)
        throw new AppError('SYS-400', { message: 'too many QR codes for this location' });
      const code = `${prefix}${String(next).padStart(2, '0')}`;
      const id = await repo.insertQrCode(tx, {
        organisationId,
        branchId,
        code,
        locationLabel: label,
      });
      await this.audit(
        tx,
        context,
        organisationId,
        branchId,
        'qr.create',
        { type: 'qr_code', id },
        null,
        { code, locationLabel: label },
        null,
      );
      return {
        id,
        code,
        locationLabel: label,
        active: true,
        scans7d: 0,
        signsPrinted: 0,
        lastPrintedAt: null,
      };
    });
  }

  /** The shopper app link an entrance QR encodes. */
  qrUrl(code: string): string {
    return `${this.deps.shopperAppUrl.replace(/\/$/, '')}/q/${code}`;
  }

  /** What a QR code's sign shows, for the actor's own branches. */
  private async signIn(tx: Tx, actor: StaffIdentity, organisationId: string, qrCodeId: string) {
    const qr = await repo.lockQrCode(tx, qrCodeId);
    if (!qr || qr.organisationId !== organisationId)
      throw new AppError('SYS-404', { message: 'no such QR code' });
    await this.branchFor(tx, actor, organisationId, qr.branchId);
    const page = await this.publicPageIn(tx, qr.branchId);
    const input: SignInput = {
      url: this.qrUrl(qr.code),
      code: qr.code,
      storeName: page.brand.displayName === 'Skipa' ? page.storeName : page.brand.displayName,
      branchName: page.branchName,
      locationLabel: qr.locationLabel,
      primary: page.brand.primary,
      onPrimary: page.brand.onPrimary,
    };
    return { qr, input };
  }

  async qrSign(actor: StaffIdentity, qrCodeId: string): Promise<{ pdf: Buffer; filename: string }> {
    const now = this.now();
    return this.scoped(actor, async (tx, organisationId) => {
      const { qr, input } = await this.signIn(tx, actor, organisationId, qrCodeId);
      const pdf = await renderQrSign(input);
      await repo.recordSignPrinted(tx, qr.id, now);
      return { pdf, filename: `${qr.code}.pdf` };
    });
  }

  /**
   * GET /v1/store/qr-codes/{id}/sign (gap 37; lead, 8 Dec 2026): what the PDF sign shows, for the
   * dashboard to draw its preview. Not counted as printed.
   */
  async qrSignContent(actor: StaffIdentity, qrCodeId: string) {
    return this.scoped(actor, async (tx, organisationId) => {
      const { input } = await this.signIn(tx, actor, organisationId, qrCodeId);
      return {
        ...input,
        heading: SIGN_TEXT.heading,
        subheading: SIGN_TEXT.subheading,
        footer: SIGN_TEXT.footer,
      };
    });
  }

  // ---- feature flags ------------------------------------------------------------------------------

  async flag(
    key: string,
    target: {
      organisationId?: string | null;
      branchId?: string | null;
      subjectId?: string | null;
    } = {},
  ): Promise<boolean> {
    const row = await this.deps.db.withPlatformTx((tx) => repo.featureFlag(tx, key));
    if (!row) return false;
    return flagApplies(row.enabled, row.rollout as Rollout, key, target);
  }
}
