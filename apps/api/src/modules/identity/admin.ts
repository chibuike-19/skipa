// The super admin and shoppers' personal data (RB-05, RB-07, SA-03, 11.1). Lists are masked; a
// 30-minute grant, asked for with a reason, unmasks one shopper (or a store's shoppers, or an
// order's) for the admin who asked, and every grant is logged where that store's head office can
// see it. "View as store" gives a read-only head office session for one store, logged in the
// store's own audit log.
import { createHash, randomBytes } from 'node:crypto';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { normaliseNigerianPhone, type PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import * as repo from './repo.ts';

const GRANT_MS = 30 * 60 * 1000;
/** A view-as session: idle like any admin session, at most an hour (SA-01, SA-03). */
const VIEW_AS_IDLE_SECONDS = 1_800;
const VIEW_AS_MS = 60 * 60 * 1000;
const PAGE = 50;

const sha256 = (token: string) => createHash('sha256').update(token).digest();

export interface AdminContext {
  actor: StaffIdentity;
  ip: string;
}

type Grant = Awaited<ReturnType<typeof repo.accessGrant>>;

function reasonOf(reason: string) {
  const text = reason.trim();
  if (text.length < 10)
    throw new AppError('SYS-400', {
      message: 'give a reason of at least 10 characters',
      details: { field: 'reason' },
    });
  return text.slice(0, 500);
}

export class PeopleAdmin {
  private readonly deps: {
    db: Database;
    crypto: PiiCrypto;
    logger: Logger;
    now?: (() => Date) | undefined;
  };

  constructor(deps: PeopleAdmin['deps']) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  private async auditIn(
    tx: Tx,
    context: AdminContext,
    row: {
      organisationId: string | null;
      action: string;
      targetType: string;
      targetId: string;
      after: unknown;
      reason: string;
    },
  ) {
    await repo.insertAudit(tx, {
      actorId: context.actor.id,
      actorRole: context.actor.role,
      organisationId: row.organisationId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      before: null,
      after: row.after,
      reason: row.reason,
      requestId: currentRequestId() ?? null,
      ipHash: this.deps.crypto.lookupKey('ip', context.ip),
    });
  }

  // ---- the reason gate (RB-05) ----------------------------------------------------------------

  /** POST /v1/admin/personal-data-access: a 30-minute grant for this admin, logged. */
  async requestAccess(
    context: AdminContext,
    input: {
      subjectType: 'shopper' | 'organisation_shoppers' | 'order';
      subjectId?: string | null | undefined;
      organisationId?: string | null | undefined;
      reason: string;
    },
  ) {
    const reason = reasonOf(input.reason);
    if (input.subjectType !== 'organisation_shoppers' && !input.subjectId)
      throw new AppError('SYS-400', {
        message: `a ${input.subjectType} grant needs its id`,
        details: { field: 'subjectId' },
      });
    if (input.subjectType === 'organisation_shoppers' && !input.organisationId)
      throw new AppError('SYS-400', {
        message: 'a store grant needs the store',
        details: { field: 'organisationId' },
      });
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    const expiresAt = new Date(now.getTime() + GRANT_MS);
    await this.deps.db.withPlatformTx((tx) =>
      repo.insertAccessGrant(tx, {
        adminUserId: context.actor.id,
        organisationId: input.organisationId ?? null,
        subjectType: input.subjectType,
        subjectId: input.subjectId ?? null,
        reason,
        grantTokenHash: sha256(token),
        grantedAt: now,
        expiresAt,
      }),
    );
    this.deps.logger.info(
      {
        event: 'admin.personal_data_access',
        subject_type: input.subjectType,
        admin_id: context.actor.id,
      },
      'personal data access granted',
    );
    return { grantToken: token, expiresAt: expiresAt.toISOString() };
  }

  private async grantIn(tx: Tx, actor: StaffIdentity, token: string | undefined): Promise<Grant> {
    if (token === undefined || token === '' || token.length > 100) return undefined;
    return repo.accessGrant(tx, actor.id, sha256(token), this.now());
  }

  private shopperOut(s: repo.ShopperAdminRow, unmasked: boolean) {
    return {
      id: s.id,
      // Masked: the first name's initial only (RB-05).
      name: unmasked ? s.name : `${s.name.slice(0, 1)}.`,
      phone: unmasked ? this.deps.crypto.decrypt(s.phoneEnc, 'pii.shoppers.phone') : null,
      phoneMasked: s.phoneMasked,
      email:
        unmasked && s.emailEnc !== null
          ? this.deps.crypto.decrypt(s.emailEnc, 'pii.shoppers.email')
          : null,
      status: s.status,
      receipts: s.receipts,
      stars: s.stars,
      storesVisited: s.storesVisited,
      createdAt: s.createdAt.toISOString(),
    };
  }

  private covers(grant: Grant, shopperId: string) {
    return grant?.subjectType === 'shopper' && grant.subjectId === shopperId;
  }

  /** GET /v1/admin/shoppers: by phone or a receipt they paid; masked unless a grant covers one. */
  async search(
    actor: StaffIdentity,
    grantToken: string | undefined,
    query: { phone?: string; receiptNumber?: string; cursor?: string },
  ) {
    const phone = query.phone?.trim() ? normaliseNigerianPhone(query.phone) : undefined;
    if (query.phone?.trim() && phone === undefined)
      throw new AppError('SYS-400', {
        message: 'not a Nigerian phone number',
        details: { field: 'phone' },
      });
    const before = query.cursor ? Buffer.from(query.cursor, 'base64url').toString('utf8') : null;
    if (before !== null && !/^[0-9a-f-]{36}$/.test(before))
      throw new AppError('SYS-400', { message: 'bad cursor', details: { field: 'cursor' } });
    return this.deps.db.withPlatformTx(async (tx) => {
      const grant = await this.grantIn(tx, actor, grantToken);
      const rows = await repo.adminShoppers(tx, {
        phoneHmac: phone === undefined ? null : this.deps.crypto.lookupKey('phone', phone),
        receiptNumber: query.receiptNumber?.trim() || null,
        before,
        limit: PAGE + 1,
      });
      const data = rows.slice(0, PAGE);
      const last = data.at(-1);
      return {
        data: data.map((s) => this.shopperOut(s, this.covers(grant, s.id))),
        nextCursor: rows.length > PAGE && last ? Buffer.from(last.id).toString('base64url') : null,
      };
    });
  }

  /**
   * GET /v1/admin/shoppers/{id}: unmasked only with a grant for this shopper. The figures (last
   * visit, spend, open refunds, devices, notice version) are always there; which stores and their
   * consents, like the name and phone, only with the grant (gap 84, RB-05).
   */
  async get(actor: StaffIdentity, grantToken: string | undefined, id: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const shopper = await repo.adminShopper(tx, id);
      if (!shopper) throw new AppError('SYS-404', { message: 'no such shopper' });
      const unmasked = this.covers(await this.grantIn(tx, actor, grantToken), id);
      return {
        ...this.shopperOut(shopper, unmasked),
        ...(await repo.adminShopperFigures(tx, id)),
        stores: unmasked ? await repo.adminShopperStores(tx, id) : null,
      };
    });
  }

  /** GET /v1/admin/shoppers/{id}/orders (gap 84): receipts across stores, with a grant only. */
  async orders(
    actor: StaffIdentity,
    grantToken: string | undefined,
    id: string,
    cursor: string | undefined,
  ) {
    let before: { issuedAt: Date; id: string } | null = null;
    if (cursor) {
      try {
        const { t, i } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
          t: string;
          i: string;
        };
        const issuedAt = new Date(t);
        if (Number.isNaN(issuedAt.getTime()) || !/^[0-9a-f-]{36}$/.test(i)) throw new Error('bad');
        before = { issuedAt, id: i };
      } catch {
        throw new AppError('SYS-400', { message: 'bad cursor', details: { field: 'cursor' } });
      }
    }
    return this.deps.db.withPlatformTx(async (tx) => {
      if (!this.covers(await this.grantIn(tx, actor, grantToken), id))
        throw new AppError('AUTH-005', {
          message: 'a personal data access grant for this shopper is needed (X-Skipa-Access-Grant)',
        });
      if (!(await repo.adminShopper(tx, id)))
        throw new AppError('SYS-404', { message: 'no such shopper' });
      const rows = await repo.adminShopperOrders(tx, id, before, PAGE + 1);
      const data = rows.slice(0, PAGE);
      const last = data.at(-1);
      return {
        data: data.map(({ channel, ...r }) => ({
          ...r,
          issuedAt: r.issuedAt.toISOString(),
          status: r.status as 'paid',
          ...(channel !== null && { channel }),
        })),
        nextCursor:
          rows.length > PAGE && last
            ? Buffer.from(JSON.stringify({ t: last.issuedAt.toISOString(), i: last.id })).toString(
                'base64url',
              )
            : null,
      };
    });
  }

  /** POST /v1/admin/shoppers/{id}/suspend: signed out everywhere; audited with the reason. */
  async suspend(context: AdminContext, id: string, reason: string) {
    const text = reasonOf(reason);
    await this.deps.db.withPlatformTx(async (tx) => {
      const shopper = await repo.adminShopper(tx, id);
      if (!shopper) throw new AppError('SYS-404', { message: 'no such shopper' });
      if (!(await repo.suspendShopper(tx, id, text, this.now())))
        throw new AppError('SYS-409', { message: `the shopper is already ${shopper.status}` });
      await this.auditIn(tx, context, {
        organisationId: null,
        action: 'shopper.suspend',
        targetType: 'shopper',
        targetId: id,
        after: { status: 'suspended' },
        reason: text,
      });
    });
  }

  // ---- view as store (SA-03) ------------------------------------------------------------------

  /**
   * POST /v1/admin/view-as: a read-only store session acting as head office (one branch if given),
   * logged in the store's own audit log with the reason.
   */
  async viewAs(
    context: AdminContext,
    input: { organisationId: string; branchId?: string | null | undefined; reason: string },
  ) {
    const reason = reasonOf(input.reason);
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    const expiresAt = new Date(now.getTime() + VIEW_AS_MS);
    await this.deps.db.withPlatformTx(async (tx) => {
      if (!(await repo.organisationAndBranch(tx, input.organisationId, input.branchId ?? null)))
        throw new AppError('SYS-409', { message: 'no such store or branch' });
      await repo.insertSession(tx, {
        tokenHash: sha256(token),
        subjectType: 'user',
        subjectId: context.actor.id,
        surface: 'store',
        deviceId: null,
        branchId: input.branchId ?? null,
        exitDeviceId: null,
        secondStepPassed: true,
        idleTimeoutSeconds: VIEW_AS_IDLE_SECONDS,
        absoluteExpiresAt: expiresAt,
        ipHash: this.deps.crypto.lookupKey('ip', context.ip),
        userAgent: null,
        viewAsOrganisationId: input.organisationId,
      });
      await this.auditIn(tx, context, {
        organisationId: input.organisationId,
        action: 'admin.view_as',
        targetType: 'organisation',
        targetId: input.organisationId,
        after: { branchId: input.branchId ?? null, expiresAt: expiresAt.toISOString() },
        reason,
      });
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }
}
