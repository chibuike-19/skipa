// Stars (PRD 5.10, ST-01–10, AD §6.13).
//
// Awarded by `stars.award` after a registered shopper walks out with a clear or matching exit
// check (ST-01), at most the rules' cap per store per WAT day (ST-03); suspended shoppers earn
// nothing. A guest who registers on the same phone can claim the last 30 days of visits (ST-07).
// `stars.reverse` takes them back when a refund is paid or a chargeback lost (ST-06). The balance is
// the ledger's sum (ST-05); history is never overwritten.
import {
  DEFAULT_RULES,
  earnsStars,
  GUEST_CLAIM_DAYS,
  reversalFor,
  rulesProblem,
  starsForVisit,
  type StarRules,
} from '@skipa/domain/stars';
import { watDate } from '@skipa/domain/time';

import type { ServerAnalytics } from '../analytics/service.ts';
import type { ExitService } from '../exit/service.ts';
import type { IdentityService } from '../identity/service.ts';
import type { PaymentsService } from '../payments/service.ts';
import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import * as repo from './repo.ts';

const RECENT = 20;
const DAY_MS = 86_400_000;
/** Orders that walked out and still count for stars (a refund in progress does not cancel them). */
const AWARDABLE = new Set(['exited', 'refund_requested', 'awaiting_head_office']);

export interface StarsDeps {
  db: Database;
  payments: PaymentsService;
  exit: ExitService;
  identity: IdentityService;
  analytics: ServerAnalytics;
  queue: Enqueuer;
  logger: Logger;
  now?: () => Date;
}

export class StarsService {
  private readonly deps: StarsDeps;
  private readonly now: () => Date;

  constructor(deps: StarsDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // ---- hooks other modules call inside their transactions ---------------------------------------

  /** After an exit check records clear or match (exit module). */
  async queueAwardIn(tx: Tx, orderId: string) {
    await this.deps.queue.enqueue(tx, 'stars.award', { orderId });
  }

  /** After a refund is paid (refunds) or a chargeback lost (disputes). */
  async queueReversalIn(
    tx: Tx,
    orderId: string,
    reason: 'refund_reversal' | 'chargeback_reversal',
  ) {
    await this.deps.queue.enqueue(tx, 'stars.reverse', { orderId, reason });
  }

  // ---- jobs -------------------------------------------------------------------------------------

  /** stars.award: idempotent (one `visit` row per order). Returns the stars added. */
  async award(orderId: string) {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const order = await this.deps.payments.orderIn(tx, orderId);
      if (
        !order ||
        order.shopperId === null ||
        order.exitedAt === null ||
        !AWARDABLE.has(order.status)
      )
        return 0;
      const checks = await this.deps.exit.checksForOrderIn(tx, order.id);
      const last = checks.filter((c) => c.completedAt !== null).at(-1);
      if (!earnsStars(last?.result ?? null)) return 0;
      if (!(await this.deps.identity.shopperIsActiveIn(tx, order.shopperId))) return 0;
      return this.grantIn(tx, {
        shopperId: order.shopperId,
        organisationId: order.organisationId,
        orderId: order.id,
        branchId: order.branchId,
        visitAt: order.exitedAt,
        reason: 'visit',
        now,
      });
    });
  }

  /** stars.reverse: minus what the order still holds, once per reason. Returns the stars taken. */
  async reverse(orderId: string, reason: 'refund_reversal' | 'chargeback_reversal') {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      let removed = 0;
      for (const holding of await repo.netForOrder(tx, orderId)) {
        const delta = reversalFor(holding.net);
        if (delta === 0) continue;
        const inserted = await repo.insertEntry(tx, {
          shopperId: holding.shopperId,
          organisationId: holding.organisationId,
          orderId,
          delta,
          reason,
          ruleVersion: holding.ruleVersion,
          awardDateWat: watDate(now),
          now,
        });
        if (!inserted) continue;
        removed += -delta;
        await this.deps.analytics.track(
          tx,
          'stars_removed',
          { shopperId: holding.shopperId, organisationId: holding.organisationId },
          { stars: -delta, reason, rule_version: holding.ruleVersion },
        );
      }
      return removed;
    });
  }

  // ---- guest claim (ST-07), inside registration ---------------------------------------------------

  /** Visits this device made as a guest in the last 30 days, now earned by the new shopper. */
  async claimGuestIn(tx: Tx, shopperId: string, deviceId: string, now: Date) {
    let claimed = 0;
    const since = new Date(now.getTime() - GUEST_CLAIM_DAYS * DAY_MS);
    for (const visit of await repo.guestVisits(tx, deviceId, since))
      claimed += await this.grantIn(tx, {
        shopperId,
        organisationId: visit.organisationId,
        orderId: visit.orderId,
        branchId: null,
        visitAt: visit.exitedAt,
        reason: 'guest_claim',
        now,
      });
    return claimed;
  }

  private async grantIn(
    tx: Tx,
    grant: {
      shopperId: string;
      organisationId: string;
      orderId: string;
      branchId: string | null;
      visitAt: Date;
      reason: 'visit' | 'guest_claim';
      now: Date;
    },
  ) {
    const rules = await this.rulesIn(tx, grant.visitAt);
    // ST-03: the cap counts by the WAT day of the visit.
    const day = watDate(grant.visitAt);
    const earned = await repo.earnedOnDay(tx, grant.shopperId, grant.organisationId, day);
    const stars = starsForVisit(rules, earned);
    if (stars === 0) return 0;
    const inserted = await repo.insertEntry(tx, {
      shopperId: grant.shopperId,
      organisationId: grant.organisationId,
      orderId: grant.orderId,
      delta: stars,
      reason: grant.reason,
      ruleVersion: rules.version,
      awardDateWat: day,
      now: grant.now,
    });
    if (!inserted) return 0;
    await this.deps.analytics.track(
      tx,
      'stars_awarded',
      {
        shopperId: grant.shopperId,
        organisationId: grant.organisationId,
        branchId: grant.branchId,
      },
      { stars, reason: grant.reason, rule_version: rules.version },
    );
    return stars;
  }

  private async rulesIn(tx: Tx, at: Date): Promise<StarRules> {
    const row = await repo.rulesAt(tx, at);
    return row
      ? { ...DEFAULT_RULES, ...(row.rules as Partial<StarRules>), version: row.version }
      : DEFAULT_RULES;
  }

  // ---- shopper (ST-04, ST-08) -------------------------------------------------------------------

  /** GET /v1/me/stars. */
  async summary(shopperId: string) {
    return this.deps.db.withPlatformTx(async (tx) => ({
      total: await repo.total(tx, shopperId),
      byStore: await repo.byStore(tx, shopperId),
      recent: await repo.recent(tx, shopperId, RECENT),
    }));
  }

  // ---- super admin (ST-02, ST-10) ---------------------------------------------------------------

  /** GET /v1/admin/loyalty: the rules in force now. */
  async rules() {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const row = await repo.rulesAt(tx, now);
      const rules = await this.rulesIn(tx, now);
      return {
        version: rules.version,
        perVisit: rules.perVisit,
        dailyCapPerStore: rules.dailyCapPerStore,
        bonuses: rules.bonuses,
        tiersEnabled: rules.tiersEnabled,
        ...(row && { effectiveFrom: row.effectiveFrom.toISOString() }),
      };
    });
  }

  /**
   * PUT /v1/admin/loyalty: a new version (never an edit of the old one). `version` must be the next
   * number, so two admins saving at once cannot overwrite each other.
   */
  async saveRules(
    actor: StaffIdentity,
    input: {
      version: number;
      perVisit: number;
      dailyCapPerStore: number;
      bonuses?: Record<string, unknown>[] | undefined;
      tiersEnabled: boolean;
      effectiveFrom?: string | undefined;
    },
  ) {
    const problem = rulesProblem(input);
    if (problem !== null)
      throw new AppError('SYS-400', {
        message:
          problem === 'tiers_off'
            ? 'tiers are not part of the MVP (ST-10)'
            : `${problem === 'per_visit' ? 'perVisit' : 'dailyCapPerStore'} must be 1–10`,
        details: {
          field:
            problem === 'per_visit'
              ? 'perVisit'
              : problem === 'daily_cap'
                ? 'dailyCapPerStore'
                : 'tiersEnabled',
        },
      });
    if ((input.bonuses ?? []).length > 0)
      throw new AppError('SYS-400', {
        message: 'bonuses are not part of the MVP',
        details: { field: 'bonuses' },
      });
    const now = this.now();
    const effectiveFrom = input.effectiveFrom === undefined ? now : new Date(input.effectiveFrom);
    if (effectiveFrom.getTime() < now.getTime() - 60_000)
      throw new AppError('SYS-400', {
        message: 'new rules cannot start in the past',
        details: { field: 'effectiveFrom' },
      });
    await this.deps.db.withPlatformTx(async (tx) => {
      const latest = await repo.lockLatestRules(tx);
      // With nothing stored, the built-in rules (version 1) are in force, so the first saved is 2.
      const next = (latest?.version ?? DEFAULT_RULES.version) + 1;
      if (input.version !== next)
        throw new AppError('SYS-409', {
          message: `the next rules version is ${String(next)}`,
          details: { expectedVersion: next },
        });
      const rules = {
        perVisit: input.perVisit,
        dailyCapPerStore: input.dailyCapPerStore,
        bonuses: [],
        tiersEnabled: false,
      };
      await repo.insertRules(tx, { version: next, rules, effectiveFrom, createdBy: actor.id, now });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        before: latest ? { version: latest.version, rules: latest.rules } : null,
        after: { version: next, rules, effectiveFrom: effectiveFrom.toISOString() },
        requestId: currentRequestId() ?? null,
      });
    });
    return {
      version: input.version,
      perVisit: input.perVisit,
      dailyCapPerStore: input.dailyCapPerStore,
      bonuses: [],
      tiersEnabled: false,
      effectiveFrom: effectiveFrom.toISOString(),
    };
  }
}
