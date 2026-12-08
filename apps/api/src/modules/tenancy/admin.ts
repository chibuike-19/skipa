// The super admin's stores (PRD 11.1, SA-04, SA-09, CS-06, CS-07, PY-12, 12.1, 12.6): organisations,
// the onboarding checklist, plan changes, the Paystack subaccount, branches, the POS connection,
// feature flags and platform settings. Every change is audited with who, what and (where the
// contract asks for one) why.
import {
  checklist,
  isOnboardingStep,
  readyToGoLive,
  type ManualStatus,
} from '@skipa/domain/onboarding';
import { SETTING_RULES, validateSettings } from '@skipa/domain/settings';
import { watDate } from '@skipa/domain/time';

import { ProviderError } from '../../integrations/http.ts';
import type { PaystackApi } from '../../integrations/paystack/types.ts';
import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { publish } from '../../platform/realtime.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import type { StaffService } from '../identity/staff-service.ts';
import type { PosService } from '../pos/service.ts';
import * as repo from './repo.ts';
import { TenancyService } from './service.ts';

const PAGE = 50;
/** What a super admin types to switch Skipa off (SA-05). */
const SWITCH_OFF = 'SWITCH OFF SKIPA';
const DAY_MS = 86_400_000;
/** Paystack's bank list changes rarely; asked at most once a day per process (gap 80). */
const BANKS_TTL_MS = DAY_MS;
const PHONE = /^\+[0-9]{8,15}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const count = (n: number) => n.toLocaleString('en-GB');
const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
/** Platform settings the super admin edits (PlatformSettings in the contract), by key. */
const SETTING_KEYS = [
  'defaults',
  'timeouts',
  'emailDailyReserve',
  'chargebackReserveLowWaterKobo',
] as const;
type SettingKey = (typeof SETTING_KEYS)[number];

export interface AdminContext {
  actor: StaffIdentity;
  ip: string;
}

function bad(field: string, message: string) {
  return new AppError('SYS-400', { message, details: { field } });
}

function reasonOf(reason: string | undefined) {
  const text = (reason ?? '').trim();
  if (text.length < 5) throw bad('reason', 'give a reason (at least 5 characters)');
  return text.slice(0, 500);
}

export class StoreAdmin {
  private readonly deps: {
    db: Database;
    paystack: PaystackApi;
    staff: StaffService;
    pos: PosService;
    tenancy: TenancyService;
    /** Ending a store starts its offboarding (privacy.store_offboarding, NF-17). */
    queue: Enqueuer;
    logger: Logger;
    now?: (() => Date) | undefined;
  };

  constructor(deps: StoreAdmin['deps']) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  private since() {
    return new Date(this.now().getTime() - 30 * DAY_MS);
  }

  private out(o: repo.OrganisationRow) {
    return {
      id: o.id,
      name: o.name,
      legalName: o.legalName,
      status: o.status,
      plan: o.plan,
      pilotEndsOn: o.pilotEndsOn,
      platformFeeBps: o.platformFeeBps,
      paystackSubaccountCode: o.paystackSubaccountCode,
      posMode: o.posMode,
      posConnector: o.posConnector,
      branches: o.branches,
      ...(o.syncHealth !== null && { syncHealth: o.syncHealth }),
      sales30dKobo: o.sales30dKobo,
      adoptionPct: null,
      city: o.city,
      branchesLive: o.branchesLive,
      branchesOnboarding: o.branchesOnboarding,
      syncFailures24h: o.syncFailures24h,
    };
  }

  private banksCache: { at: number; banks: { code: string; name: string }[] } | undefined;

  /** GET /v1/admin/banks (gap 80): Paystack's Nigerian banks for the subaccount form, cached. */
  async banks() {
    const now = this.now().getTime();
    if (this.banksCache && now - this.banksCache.at < BANKS_TTL_MS) return this.banksCache.banks;
    const banks = [...(await this.deps.paystack.listBanks())].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    this.banksCache = { at: now, banks };
    return banks;
  }

  /** GET /v1/admin/organisations/{id}/branches (gap 77): every branch, with its switch. */
  async branches(id: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      await this.organisationIn(tx, id);
      return (await repo.adminBranches(tx, id)).map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        area: b.area,
        city: b.city,
        status: b.status,
        skipaStatus: b.skipa_enabled ? 'on' : 'off',
        switchedOffAt: b.switched_off_at,
        switchedOffReason: b.switched_off_reason,
      }));
    });
  }

  private async organisationIn(tx: Tx, id: string, lock = false) {
    const o = await repo.organisationById(tx, id, this.since(), lock);
    if (!o) throw new AppError('SYS-404', { message: 'no such store' });
    return o;
  }

  private async audit(
    tx: Tx,
    context: AdminContext,
    row: {
      organisationId: string | null;
      action: string;
      targetType: string;
      targetId: string | null;
      before: unknown;
      after: unknown;
      reason?: string | null;
    },
  ) {
    await repo.insertPlatformAudit(tx, {
      actorId: context.actor.id,
      actorRole: context.actor.role,
      requestId: currentRequestId() ?? null,
      reason: row.reason ?? null,
      organisationId: row.organisationId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      before: row.before,
      after: row.after,
    });
  }

  // ---- organisations --------------------------------------------------------------------------

  /** GET /v1/admin/organisations: search by name, filter by status, newest first. */
  async list(query: { q?: string; status?: string; cursor?: string }) {
    const before = query.cursor ? Buffer.from(query.cursor, 'base64url').toString('utf8') : null;
    if (before !== null && !/^[0-9a-f-]{36}$/.test(before)) throw bad('cursor', 'bad cursor');
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.listOrganisations(tx, {
        q: query.q?.trim() || null,
        status: query.status?.trim() || null,
        before,
        limit: PAGE + 1,
        since: this.since(),
      }),
    );
    const data = rows.slice(0, PAGE);
    const last = data.at(-1);
    return {
      data: data.map((o) => this.out(o)),
      nextCursor: rows.length > PAGE && last ? Buffer.from(last.id).toString('base64url') : null,
    };
  }

  async get(id: string) {
    return this.out(await this.deps.db.withPlatformTx((tx) => this.organisationIn(tx, id)));
  }

  /**
   * POST /v1/admin/organisations: a store starts onboarding, and its first head office admin is
   * invited by email in the same transaction (409 when the email already has an account).
   */
  async create(
    context: AdminContext,
    input: {
      name: string;
      legalName: string;
      plan: 'pilot' | 'paid';
      pilotEndsOn?: string | undefined;
      platformFeeBps?: number | undefined;
      headOfficeEmail: string;
      headOfficeName?: string | undefined;
    },
  ) {
    const name = input.name.trim();
    const legalName = input.legalName.trim();
    if (name.length < 2 || name.length > 80) throw bad('name', 'name is 2–80 characters');
    if (legalName.length < 2 || legalName.length > 160)
      throw bad('legalName', 'legal name is 2–160 characters');
    if (input.plan === 'pilot' && !input.pilotEndsOn)
      throw bad('pilotEndsOn', 'a pilot needs an end date');
    const email = input.headOfficeEmail.trim().toLowerCase();
    return this.deps.db.withPlatformTx(async (tx) => {
      const id = await repo.insertOrganisation(tx, {
        name,
        legalName,
        plan: input.plan,
        pilotEndsOn: input.pilotEndsOn ?? null,
        platformFeeBps: input.platformFeeBps ?? 200,
        headOfficeEmail: email,
      });
      await this.deps.staff.inviteFirstHeadOfficeIn(tx, context, {
        organisationId: id,
        organisationName: name,
        name: input.headOfficeName?.trim() || 'Head office',
        email,
      });
      const created = await this.organisationIn(tx, id);
      await this.audit(tx, context, {
        organisationId: id,
        action: 'organisation.create',
        targetType: 'organisation',
        targetId: id,
        before: null,
        after: { name, plan: input.plan, platformFeeBps: created.platformFeeBps },
      });
      return this.out(created);
    });
  }

  /** PATCH /v1/admin/organisations/{id} (RB-04): name, status or fee, with a reason. */
  async update(
    context: AdminContext,
    id: string,
    patch: {
      name?: string | undefined;
      status?: 'onboarding' | 'pilot' | 'live' | 'paused' | 'ended' | undefined;
      platformFeeBps?: number | undefined;
      targetGoLiveOn?: string | null | undefined;
      itContact?: { name: string; email?: string | undefined; phone?: string | undefined } | null;
      skipaLeadUserId?: string | null | undefined;
      reason: string;
    },
  ) {
    const reason = reasonOf(patch.reason);
    const contact = this.itContactOf(patch.itContact);
    if (
      patch.targetGoLiveOn !== undefined &&
      patch.targetGoLiveOn !== null &&
      !/^\d{4}-\d{2}-\d{2}$/.test(patch.targetGoLiveOn)
    )
      throw bad('targetGoLiveOn', 'targetGoLiveOn is a date');
    if (
      patch.platformFeeBps !== undefined &&
      (!Number.isInteger(patch.platformFeeBps) ||
        patch.platformFeeBps < 0 ||
        patch.platformFeeBps > 2_000)
    )
      throw bad('platformFeeBps', 'the fee is 0–2000 basis points');
    const name = patch.name?.trim();
    if (name !== undefined && (name.length < 2 || name.length > 80))
      throw bad('name', 'name is 2–80 characters');
    return this.deps.db.withPlatformTx(async (tx) => {
      const before = await this.organisationIn(tx, id, true);
      if (before.status === 'ended')
        throw new AppError('SYS-409', { message: 'this store has ended; nothing more changes' });
      if (
        patch.skipaLeadUserId !== undefined &&
        patch.skipaLeadUserId !== null &&
        !(await repo.skipaTeamMember(tx, patch.skipaLeadUserId))
      )
        throw bad('skipaLeadUserId', 'the lead is an active member of the Skipa team');
      const set = {
        ...(name !== undefined && { name }),
        ...(patch.status !== undefined && { status: patch.status }),
        ...(patch.platformFeeBps !== undefined && { platformFeeBps: patch.platformFeeBps }),
        ...(patch.status === 'ended' && { endedAt: this.now() }),
        ...(patch.targetGoLiveOn !== undefined && { targetGoLiveOn: patch.targetGoLiveOn }),
        ...(contact !== undefined && contact),
        ...(patch.skipaLeadUserId !== undefined && { skipaLeadUserId: patch.skipaLeadUserId }),
      };
      if (Object.keys(set).length === 0) throw bad('status', 'nothing to change');
      await repo.updateOrganisation(tx, id, set);
      if (patch.status === 'ended')
        await this.deps.queue.enqueue(tx, 'privacy.store_offboarding', {
          organisationId: id,
          requestedBy: context.actor.id,
        });
      await this.audit(tx, context, {
        organisationId: id,
        action: 'organisation.update',
        targetType: 'organisation',
        targetId: id,
        before: { name: before.name, status: before.status, platformFeeBps: before.platformFeeBps },
        after: set,
        reason,
      });
      return this.out(await this.organisationIn(tx, id));
    });
  }

  /** The store's IT contact as columns; null clears it, undefined leaves it. */
  private itContactOf(
    input:
      { name: string; email?: string | undefined; phone?: string | undefined } | null | undefined,
  ) {
    if (input === undefined) return undefined;
    if (input === null) return { itContactName: null, itContactEmail: null, itContactPhone: null };
    const name = input.name.trim();
    if (name.length < 2 || name.length > 120)
      throw bad('itContact.name', 'name is 2–120 characters');
    const email = input.email?.trim().toLowerCase() || null;
    if (email !== null && (!EMAIL.test(email) || email.length > 254))
      throw bad('itContact.email', 'that is not an email address');
    const phone = input.phone?.replace(/[\s-]/g, '') || null;
    if (phone !== null && !PHONE.test(phone))
      throw bad('itContact.phone', 'the phone number is in +234… form');
    return { itContactName: name, itContactEmail: email, itContactPhone: phone };
  }

  /** POST /v1/admin/organisations/{id}/plan (SA-09, CS-07): pilot ↔ paid, with a reason. */
  async changePlan(
    context: AdminContext,
    id: string,
    input: {
      plan: 'pilot' | 'paid';
      pilotEndsOn?: string | undefined;
      platformFeeBps?: number | undefined;
      reason: string;
    },
  ) {
    const reason = reasonOf(input.reason);
    if (input.plan === 'pilot' && !input.pilotEndsOn)
      throw bad('pilotEndsOn', 'a pilot needs an end date');
    const fee = input.platformFeeBps;
    if (fee !== undefined && (!Number.isInteger(fee) || fee < 0 || fee > 2_000))
      throw bad('platformFeeBps', 'the fee is 0–2000 basis points');
    return this.deps.db.withPlatformTx(async (tx) => {
      const before = await this.organisationIn(tx, id, true);
      if (
        before.plan === input.plan &&
        (input.pilotEndsOn ?? before.pilotEndsOn) === before.pilotEndsOn &&
        (fee ?? before.platformFeeBps) === before.platformFeeBps
      )
        throw new AppError('SYS-409', { message: `the store is already on ${input.plan}` });
      const set = {
        plan: input.plan,
        pilotEndsOn: input.plan === 'pilot' ? (input.pilotEndsOn ?? null) : before.pilotEndsOn,
        ...(fee !== undefined && { platformFeeBps: fee }),
      };
      await repo.updateOrganisation(tx, id, set);
      await this.audit(tx, context, {
        organisationId: id,
        action: 'organisation.plan_change',
        targetType: 'organisation',
        targetId: id,
        before: {
          plan: before.plan,
          pilotEndsOn: before.pilotEndsOn,
          platformFeeBps: before.platformFeeBps,
        },
        after: set,
        reason,
      });
      return this.out(await this.organisationIn(tx, id));
    });
  }

  /**
   * POST /v1/admin/organisations/{id}/subaccount (PY-12): Paystack pays the store's share to its
   * own bank. Skipa's percentage is 0: its fee is charged per order (AD §6.6). Only the last 4
   * digits of the account are kept.
   */
  async createSubaccount(
    context: AdminContext,
    id: string,
    input: { bankCode: string; accountNumber: string },
  ) {
    const organisation = await this.deps.db.withPlatformTx((tx) => this.organisationIn(tx, id));
    if (organisation.paystackSubaccountCode !== null)
      throw new AppError('SYS-409', { message: 'this store already has a Paystack subaccount' });
    let created;
    try {
      created = await this.deps.paystack.createSubaccount({
        businessName: organisation.legalName,
        bankCode: input.bankCode.trim(),
        accountNumber: input.accountNumber,
        percentageCharge: 0,
      });
    } catch (error) {
      if (error instanceof ProviderError && !error.retryable)
        throw bad('accountNumber', 'Paystack refused the bank details; check the bank and account');
      throw error;
    }
    return this.deps.db.withPlatformTx(async (tx) => {
      const before = await this.organisationIn(tx, id, true);
      if (before.paystackSubaccountCode !== null)
        throw new AppError('SYS-409', { message: 'this store already has a Paystack subaccount' });
      await repo.updateOrganisation(tx, id, {
        paystackSubaccountCode: created.subaccountCode,
        paystackSubaccountStatus: 'active',
        settlementBankName: created.bankName,
        settlementAccountLast4: input.accountNumber.slice(-4),
      });
      await this.audit(tx, context, {
        organisationId: id,
        action: 'organisation.subaccount_create',
        targetType: 'organisation',
        targetId: id,
        before: null,
        after: {
          subaccountCode: created.subaccountCode,
          accountLast4: input.accountNumber.slice(-4),
        },
      });
      return this.out(await this.organisationIn(tx, id));
    });
  }

  // ---- onboarding checklist ---------------------------------------------------------------------

  private async checklistIn(tx: Tx, id: string) {
    const facts = await repo.onboardingFacts(tx, id);
    if (!facts) throw new AppError('SYS-404', { message: 'no such store' });
    const o = await this.organisationIn(tx, id);
    const c = facts.counts;
    // Gap 79: what Skipa can see behind each step ("3,920 products · 41 departments mapped").
    const detail: Record<string, string | null> = {
      agreement_signed: o.agreementSignedOn && `Signed ${o.agreementSignedOn}`,
      paystack_subaccount:
        c.subaccountCode && [c.subaccountCode, c.bankName].filter(Boolean).join(' · '),
      pos_connected: c.posConnector && [c.posConnector, c.posMode, c.posStatus].join(' · '),
      catalogue_imported:
        c.products > 0
          ? `${plural(c.products, 'product')} · ${plural(c.departments, 'department')} mapped`
          : null,
      weights_complete:
        c.products === 0
          ? null
          : c.missingWeights === 0
            ? 'Every product has a weight'
            : `${plural(c.missingWeights, 'product')} without a weight`,
      baselines_collected: c.baselines > 0 ? plural(c.baselines, 'baseline') : null,
      staff_invited: c.staff > 0 ? `${plural(c.staff, 'staff member')} invited` : null,
      qr_printed:
        c.qrCodes > 0 ? `${count(c.qrPrinted)} of ${plural(c.qrCodes, 'sign')} printed` : null,
      go_live_approved: o.targetGoLiveOn && `Target ${o.targetGoLiveOn}`,
    };
    return checklist(facts, await repo.onboardingRows(tx, id)).map((s) => ({
      ...s,
      detail: detail[s.key] ?? null,
    }));
  }

  private async checklistOut(tx: Tx, id: string) {
    const steps = await this.checklistIn(tx, id);
    const o = await this.organisationIn(tx, id);
    const ctx = await repo.onboardingContext(tx, id);
    const posted = ctx?.first_posted_at ?? null;
    return {
      organisationId: id,
      steps,
      targetGoLiveOn: o.targetGoLiveOn,
      contacts: {
        headOffice:
          ctx?.ho_email === undefined || ctx.ho_email === null
            ? null
            : { name: ctx.ho_name ?? '', email: ctx.ho_email },
        it:
          o.itContactName === null
            ? null
            : { name: o.itContactName, email: o.itContactEmail, phone: o.itContactPhone },
        skipaLead:
          o.skipaLeadUserId === null
            ? null
            : { id: o.skipaLeadUserId, name: o.skipaLeadName ?? '' },
      },
      // The POS test before go-live: the last catalogue sync, and the first sale that reached it.
      stagingTest: {
        status:
          ctx?.sync_status === undefined || ctx.sync_status === null
            ? 'not_run'
            : ctx.sync_status === 'failed'
              ? 'failed'
              : ctx.sync_status === 'running'
                ? 'running'
                : o.posMode === 'file' || posted !== null
                  ? 'passed'
                  : 'catalogue_only',
        lastSyncAt: ctx?.sync_at ?? null,
        productsSeen: ctx?.products_seen ?? null,
        errorCode: ctx?.sync_error ?? null,
        firstSalePostedAt: posted,
      },
    };
  }

  async onboarding(id: string) {
    return this.deps.db.withPlatformTx((tx) => this.checklistOut(tx, id));
  }

  /**
   * PUT …/onboarding/{stepKey}: tick, untick or mark a step not applicable, with a note. Go-live
   * needs every other step done (409). Ticking the agreement records the date it was signed.
   */
  async updateStep(
    context: AdminContext,
    id: string,
    stepKey: string,
    input: { status: ManualStatus; note?: string | undefined },
  ) {
    if (!isOnboardingStep(stepKey))
      throw new AppError('SYS-404', { message: `no step ${stepKey}` });
    const note = input.note?.trim().slice(0, 500) || null;
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      await this.organisationIn(tx, id, true);
      if (
        stepKey === 'go_live_approved' &&
        input.status === 'done' &&
        !readyToGoLive(await this.checklistIn(tx, id))
      )
        throw new AppError('SYS-409', {
          message: 'every other step must be done before go-live is approved',
        });
      await repo.saveOnboardingStep(tx, {
        organisationId: id,
        stepKey,
        status: input.status,
        note,
        by: context.actor.id,
        now,
      });
      if (stepKey === 'agreement_signed' && input.status === 'done')
        await repo.updateOrganisation(tx, id, { agreementSignedOn: watDate(now) });
      await this.audit(tx, context, {
        organisationId: id,
        action: 'organisation.onboarding_step',
        targetType: 'organisation',
        targetId: id,
        before: null,
        after: { stepKey, status: input.status, note },
      });
      return this.checklistOut(tx, id);
    });
  }

  // ---- branches and POS -------------------------------------------------------------------------

  /** POST …/branches: a new branch, onboarding and switched off until the store turns it on. */
  async createBranch(
    context: AdminContext,
    id: string,
    input: {
      code: string;
      name: string;
      addressLine: string;
      area: string;
      city?: string | undefined;
      latitude?: number | undefined;
      longitude?: number | undefined;
      phone?: string | undefined;
      openingHours?: Record<string, unknown> | undefined;
    },
  ) {
    for (const [field, value] of [
      ['name', input.name],
      ['addressLine', input.addressLine],
      ['area', input.area],
    ] as const)
      if (value.trim().length < 2 || value.length > 160)
        throw bad(field, `${field} is 2–160 characters`);
    if (input.latitude !== undefined && Math.abs(input.latitude) > 90)
      throw bad('latitude', 'latitude is −90 to 90');
    if (input.longitude !== undefined && Math.abs(input.longitude) > 180)
      throw bad('longitude', 'longitude is −180 to 180');
    const branchId = await this.deps.db.withPlatformTx(async (tx) => {
      await this.organisationIn(tx, id, true);
      const created = await repo.insertBranch(tx, {
        organisationId: id,
        code: input.code,
        name: input.name.trim(),
        addressLine: input.addressLine.trim(),
        area: input.area.trim(),
        city: input.city?.trim() || 'Lagos',
        latitude: input.latitude === undefined ? null : String(input.latitude),
        longitude: input.longitude === undefined ? null : String(input.longitude),
        phone: input.phone?.trim() || null,
        openingHours: input.openingHours ?? {},
      });
      if (created === null)
        throw new AppError('SYS-409', { message: `this store already has a branch ${input.code}` });
      await this.audit(tx, context, {
        organisationId: id,
        action: 'branch.create',
        targetType: 'branch',
        targetId: created,
        before: null,
        after: { code: input.code, name: input.name.trim() },
      });
      return created;
    });
    return this.deps.tenancy.publicPage(branchId);
  }

  /** POST …/pos-connection (12.1, 12.6): the store's connector, mode and credentials. */
  async configurePos(
    context: AdminContext,
    id: string,
    input: Parameters<PosService['configureIn']>[2],
  ) {
    return this.deps.db.withPlatformTx(async (tx) => {
      await this.organisationIn(tx, id, true);
      const health = await this.deps.pos.configureIn(tx, id, input);
      await this.audit(tx, context, {
        organisationId: id,
        action: 'pos.configure',
        targetType: 'pos_connection',
        targetId: id,
        before: null,
        // Never the credentials.
        after: {
          connectorKey: input.connectorKey,
          mode: input.mode,
          status: input.status ?? 'testing',
          credentialsChanged: input.config !== undefined,
        },
      });
      return health;
    });
  }

  // ---- switches (SA-05) -----------------------------------------------------------------------------

  private switchInput(input: { enabled: boolean; reason: string; confirmation: string }) {
    const reason = reasonOf(input.reason);
    // Switching off is typed out in full, so it is never a slip (SA-05).
    if (!input.enabled && input.confirmation.trim() !== SWITCH_OFF)
      throw bad('confirmation', `type ${SWITCH_OFF} to switch off`);
    return reason;
  }

  /** POST /v1/admin/branches/{id}/switch: one branch on or off, for any store. */
  async switchBranch(
    context: AdminContext,
    branchId: string,
    input: { enabled: boolean; reason: string; confirmation: string },
  ) {
    const reason = this.switchInput(input);
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const branch = await repo.lockBranch(tx, branchId);
      if (!branch) throw new AppError('SYS-404', { message: 'no such branch' });
      if (branch.skipaEnabled === input.enabled)
        throw new AppError('SYS-409', {
          message: `Skipa is already ${input.enabled ? 'on' : 'off'} at this branch`,
        });
      await repo.switchBranch(tx, branchId, input.enabled, context.actor.id, reason, now);
      await repo.insertPlatformAudit(tx, {
        actorId: context.actor.id,
        actorRole: context.actor.role,
        organisationId: branch.organisationId,
        action: input.enabled ? 'branch.switch_on' : 'branch.switch_off',
        targetType: 'branch',
        targetId: branchId,
        before: { skipaEnabled: branch.skipaEnabled },
        after: { skipaEnabled: input.enabled, by: 'skipa' },
        reason,
        requestId: currentRequestId() ?? null,
      });
    });
    return this.deps.tenancy.publicPage(branchId);
  }

  /**
   * POST /v1/admin/platform/switch: Skipa on or off for every store at once. Off, every branch shows
   * "off" and check-ins stop; on again, each branch goes back to its own switch.
   */
  async switchPlatform(
    context: AdminContext,
    input: { enabled: boolean; reason: string; confirmation: string },
  ) {
    const reason = this.switchInput(input);
    await this.deps.db.withPlatformTx(async (tx) => {
      if ((await this.deps.tenancy.platformOnIn(tx)) === input.enabled)
        throw new AppError('SYS-409', {
          message: `Skipa is already ${input.enabled ? 'on' : 'off'}`,
        });
      await this.deps.tenancy.savePlatformSettingIn(
        tx,
        TenancyService.PLATFORM_SWITCH,
        { enabled: input.enabled, reason, at: this.now().toISOString() },
        context.actor.id,
      );
      // Gap 76: every super admin's page learns of it (ids and state only; they refetch).
      await publish(tx.$client, 'platform', 'platform.switched', {
        on: input.enabled,
        at: this.now().toISOString(),
      });
      await this.audit(tx, context, {
        organisationId: null,
        action: input.enabled ? 'platform.switch_on' : 'platform.switch_off',
        targetType: 'platform',
        targetId: null,
        before: { enabled: !input.enabled },
        after: { enabled: input.enabled },
        reason,
      });
    });
    this.deps.logger.warn(
      {
        event: input.enabled ? 'platform.switched_on' : 'platform.switched_off',
        by: context.actor.id,
      },
      input.enabled ? 'Skipa switched on for every store' : 'Skipa switched off for every store',
    );
  }

  // ---- feature flags (SA-04, D-23) ----------------------------------------------------------------

  private flagOut(f: Awaited<ReturnType<typeof repo.listFeatureFlags>>[number]) {
    return {
      key: f.key,
      description: f.description,
      enabled: f.enabled,
      rollout: f.rollout as { organisationIds?: string[]; branchIds?: string[]; percent?: number },
      updatedAt: f.updatedAt.toISOString(),
      // Gap 99: who changed it last; null for Skipa's own setup.
      updatedByName: f.updatedByName,
    };
  }

  async flags() {
    return (await this.deps.db.withPlatformTx((tx) => repo.listFeatureFlags(tx))).map((f) =>
      this.flagOut(f),
    );
  }

  /** PATCH /v1/admin/feature-flags/{key}: on/off and who it applies to, with a reason. */
  async updateFlag(
    context: AdminContext,
    key: string,
    patch: {
      enabled?: boolean | undefined;
      rollout?: Record<string, unknown> | undefined;
      reason: string;
    },
  ) {
    const reason = reasonOf(patch.reason);
    const rollout = patch.rollout === undefined ? undefined : this.rolloutOf(patch.rollout);
    return this.deps.db.withPlatformTx(async (tx) => {
      const before = await repo.lockFeatureFlag(tx, key);
      if (!before) throw new AppError('SYS-404', { message: `no flag ${key}` });
      const after = {
        enabled: patch.enabled ?? before.enabled,
        rollout: rollout ?? before.rollout,
      };
      await repo.updateFeatureFlag(tx, key, { ...after, by: context.actor.id, now: this.now() });
      await this.audit(tx, context, {
        organisationId: null,
        action: 'feature_flag.update',
        targetType: 'feature_flag',
        targetId: null,
        before: { key, enabled: before.enabled, rollout: before.rollout },
        after: { key, ...after },
        reason,
      });
      const updated = await repo.lockFeatureFlag(tx, key);
      if (!updated) throw new Error('flag vanished');
      return this.flagOut(updated);
    });
  }

  private rolloutOf(raw: Record<string, unknown>) {
    const ids = (field: string, value: unknown) => {
      if (value === undefined) return undefined;
      if (
        !Array.isArray(value) ||
        value.some((v) => typeof v !== 'string' || !/^[0-9a-f-]{36}$/.test(v))
      )
        throw bad(`rollout.${field}`, `${field} is a list of ids`);
      return value as string[];
    };
    const unknown = Object.keys(raw).filter(
      (k) => !['organisationIds', 'branchIds', 'percent'].includes(k),
    );
    if (unknown.length > 0) throw bad('rollout', `unknown rollout fields: ${unknown.join(', ')}`);
    const percent = raw.percent;
    if (
      percent !== undefined &&
      (!Number.isInteger(percent) || (percent as number) < 0 || (percent as number) > 100)
    )
      throw bad('rollout.percent', 'percent is 0–100');
    const organisationIds = ids('organisationIds', raw.organisationIds);
    const branchIds = ids('branchIds', raw.branchIds);
    return {
      ...(organisationIds && { organisationIds }),
      ...(branchIds && { branchIds }),
      ...(percent !== undefined && { percent: percent as number }),
    };
  }

  // ---- platform settings (CS-06) ------------------------------------------------------------------

  async settings() {
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.platformSettingsFor(tx, SETTING_KEYS),
    );
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Partial<
      Record<SettingKey, unknown>
    >;
  }

  /** PATCH /v1/admin/settings: only the keys sent change; each is audited. */
  async updateSettings(context: AdminContext, input: Partial<Record<SettingKey, unknown>>) {
    const checks: Record<SettingKey, (v: unknown) => boolean> = {
      // Gap 99: numbers only; a branch setting within its own limits, as new branches start with.
      defaults: (v) => {
        if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
        const entries = Object.entries(v as Record<string, unknown>);
        if (entries.some(([, x]) => typeof x !== 'number' || !Number.isInteger(x))) return false;
        const branch = Object.fromEntries(entries.filter(([k]) => k in SETTING_RULES));
        return (
          validateSettings(branch, {
            channelCardEnabled: true,
            channelTransferEnabled: true,
            channelUssdEnabled: true,
          }).length === 0
        );
      },
      timeouts: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
      emailDailyReserve: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100,
      chargebackReserveLowWaterKobo: (v) => Number.isInteger(v) && (v as number) >= 0,
    };
    const changes = SETTING_KEYS.filter((k) => input[k] !== undefined);
    if (changes.length === 0) throw bad('settings', 'nothing to change');
    for (const k of changes) if (!checks[k](input[k])) throw bad(k, `${k} is not a valid value`);
    await this.deps.db.withPlatformTx(async (tx) => {
      const before = Object.fromEntries(
        (await repo.platformSettingsFor(tx, changes)).map((r) => [r.key, r.value]),
      );
      for (const k of changes)
        await this.deps.tenancy.savePlatformSettingIn(tx, k, input[k], context.actor.id);
      await this.audit(tx, context, {
        organisationId: null,
        action: 'platform_settings.update',
        targetType: 'platform_settings',
        targetId: null,
        before,
        after: Object.fromEntries(changes.map((k) => [k, input[k]])),
      });
    });
    this.deps.logger.info(
      { event: 'platform_settings.updated', keys: changes },
      'platform settings changed',
    );
    return this.settings();
  }
}
