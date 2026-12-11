// Exit (PRD 6, EX-01–07, AD §6.5).
//
// The exit plan is decided once when an order becomes Paid, from the branch settings in force at
// that moment, and never changed afterwards (exit_plans is append-only).
//
// At the exit the checker scans the receipt's QR (or types its number). The server checks it and,
// for a receipt that is not flagged, records a clear check, uses up the receipt and marks the
// order Exited in the same step. A flagged receipt opens a check: the checker ticks the flagged
// items (and weighs a large basket) and completes it as match or mismatch. There is no endpoint
// for checks made offline: the exit app only works online (D-16, EX-10).
import { randomInt } from 'node:crypto';

import {
  drawRandomCheck,
  expectedWeightGrams,
  flagReasons,
  RANDOM_RATES,
  type FlagReason,
  type PlanItem,
  type RandomRate,
} from '@skipa/domain/exit';

import { formatWatTime, startOfWatDay, watDate } from '@skipa/domain/time';

import type { ServerAnalytics } from '../analytics/service.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { PaymentsService } from '../payments/service.ts';
import type { ReceiptsService } from '../receipts/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import type { SessionIdentity, StaffIdentity } from '../../platform/auth.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { currentRequestId } from '../../platform/context.ts';
import { AppError } from '../../platform/errors.ts';
import { branchShort, type ExitTokens } from '../../platform/exit-tokens.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import { publish } from '../../platform/realtime.ts';
import * as repo from './repo.ts';

const DAY_MS = 86_400_000;

export interface ExitPlan {
  flagged: boolean;
  randomCheck: boolean;
  reasons: FlagReason[];
  expectedWeightGrams: number;
}

export interface ExitDeps {
  db: Database;
  tenancy: TenancyService;
  receipts: ReceiptsService;
  notifications: NotificationsService;
  analytics: ServerAnalytics;
  exitTokens: ExitTokens;
  identity: IdentityService;
  logger: Logger;
  now?: () => Date;
}

/** The checker at the exit: a staff user on an exit session bound to a branch. */
export interface Checker {
  user: StaffIdentity;
  session: SessionIdentity;
}

type InvalidReason =
  'not_paid' | 'already_used' | 'expired' | 'other_branch' | 'not_found' | 'refunded';

const REFUNDED = new Set(['refunded', 'partially_refunded', 'chargeback_lost']);
const PAID = new Set([
  'paid',
  'exited',
  'refund_requested',
  'awaiting_head_office',
  'disputed',
  'chargeback_won',
]);
const RECEIPT_NUMBER = /^([A-Z]{2,4})-(\d{5,})$/;
const ABANDON_AFTER_MS = 30 * 60_000;
const MISMATCH_REASONS = new Set([
  'item_missing',
  'extra_item',
  'wrong_item',
  'weight_out_of_tolerance',
  'other',
]);

/** NF-26, AD §6.5: offline after 45 s without a heartbeat; the manager is alerted at 60 s. */
const OFFLINE_AFTER_MS = 45_000;
const ALERT_AFTER_MS = 60_000;
/** EX-08: signals over the trailing 30 days, computed each morning. */
const SIGNAL_WINDOW_DAYS = 30;

const noCheck = () => new AppError('EXIT-003', { message: 'no open check with this id' });

/** Quickest flagged checks shown beside a checker's figures (EX-08). */
const FASTEST_FLAGGED = 5;

function queryDate(value: string | undefined, field: string) {
  if (value === undefined) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime()))
    throw new AppError('SYS-400', { message: `${field} is not a date`, details: { field } });
  return d;
}

/** ExitLogFigures from a figures row. */
function logFigures(r: repo.LogFiguresRow) {
  const decided = r.flagged_matches + r.flagged_mismatches;
  return {
    checks: r.checks,
    flagged: r.flagged,
    byResult: {
      clear: r.clear,
      match: r.match,
      mismatch: r.mismatch,
      invalid: r.invalid,
      abandoned: r.abandoned,
      open: r.open,
    },
    mismatchRateBps: decided === 0 ? null : Math.round((r.flagged_mismatches / decided) * 10_000),
    medianFlaggedCheckSeconds:
      r.median_flagged_ms === null ? null : Math.round(r.median_flagged_ms / 1000),
    medianPaymentToCheckSeconds:
      r.median_to_check_seconds === null ? null : Math.round(r.median_to_check_seconds),
  };
}

/** The figures a checker signal may carry (CheckerSignal.metrics). */
const SIGNAL_METRICS = [
  'flaggedChecks',
  'mismatchRateBps',
  'branchMismatchRateBps',
  'medianDurationMs',
  'largeBaskets',
  'notWeighed',
] as const;

export class ExitService {
  /** Stars for the visit (ST-01); attached once the stars module exists. */
  stars: { queueAwardIn(tx: Tx, orderId: string): Promise<void> } | undefined;

  private readonly deps: ExitDeps;
  private readonly tenancy: TenancyService;
  private readonly now: () => Date;
  /** Payments depends on exit (the plan at Paid); exit's use of payments is wired after both exist. */
  orders: PaymentsService | undefined;

  constructor(deps: ExitDeps) {
    this.deps = deps;
    this.tenancy = deps.tenancy;
    this.now = deps.now ?? (() => new Date());
  }

  private get payments(): PaymentsService {
    if (!this.orders) throw new Error('exit service used before payments was attached');
    return this.orders;
  }

  /** Inside the transaction that marks the order Paid. */
  async decidePlan(
    tx: Tx,
    order: {
      id: string;
      organisationId: string;
      branchId: string;
      deviceId: string;
      shopperId: string | null;
      items: PlanItem[];
    },
    now: Date,
  ): Promise<ExitPlan> {
    const terms = await this.tenancy.exitTermsIn(tx, order.branchId, order.organisationId);
    const recentMismatch =
      terms.rules.previousMismatch &&
      (await repo.recentMismatch(
        tx,
        { deviceId: order.deviceId, shopperId: order.shopperId },
        new Date(now.getTime() - terms.previousMismatchDays * DAY_MS),
      ));
    const reasons = flagReasons(order.items, terms.rules, { recentMismatch });

    // Every paid receipt takes its place in the branch's block, flagged by rules or not, so the
    // random rate holds over all receipts (6.6 AC).
    const rate = (RANDOM_RATES as readonly number[]).includes(terms.randomRatePct)
      ? (terms.randomRatePct as RandomRate)
      : 5;
    const block = await repo.lockBlock(tx, order.branchId);
    const draw = drawRandomCheck(
      block && (RANDOM_RATES as readonly number[]).includes(block.ratePct)
        ? {
            rate: block.ratePct as RandomRate,
            size: block.blockSize,
            positions: block.selectedPositions,
            next: block.nextPosition,
          }
        : undefined,
      rate,
      (max) => randomInt(max),
    );
    await repo.saveBlock(tx, {
      branchId: order.branchId,
      organisationId: order.organisationId,
      ratePct: draw.state.rate,
      blockSize: draw.state.size,
      selectedPositions: draw.state.positions,
      nextPosition: draw.state.next,
      newBlock: draw.state.next === 1,
      now,
    });

    const plan: ExitPlan = {
      flagged: reasons.length > 0 || draw.selected,
      randomCheck: draw.selected,
      reasons,
      expectedWeightGrams: expectedWeightGrams(order.items),
    };
    await repo.insertPlan(tx, {
      orderId: order.id,
      organisationId: order.organisationId,
      flagged: plan.flagged,
      randomCheck: plan.randomCheck,
      randomRatePct: rate,
      reasons: plan.reasons,
      expectedWeightGrams: plan.expectedWeightGrams,
      now,
    });
    return plan;
  }

  // ---- lookup (EX-01–03, EX-07, SH-23, CS-02) ----------------------------------------------------

  private branchOf(checker: Checker): string {
    const branchId = checker.session.branchId;
    if (branchId === null || checker.user.organisationId === null)
      throw new AppError('AUTH-005', { message: 'exit sessions are bound to a branch' });
    return branchId;
  }

  async lookup(
    checker: Checker,
    input: { qrPayload?: string | undefined; receiptNumber?: string | undefined },
  ) {
    const branchId = this.branchOf(checker);
    if ((input.qrPayload === undefined) === (input.receiptNumber === undefined))
      throw new AppError('SYS-400', {
        message: 'send the QR payload or the receipt number',
        details: { field: 'qrPayload' },
      });
    let tokenId: string | undefined;
    if (input.qrPayload !== undefined) {
      const claims = this.deps.exitTokens.verify(input.qrPayload);
      if (!claims) throw new AppError('EXIT-002', { message: 'exit QR signature invalid' });
      tokenId = claims.tokenId;
    }
    const now = this.now();
    const lookupMethod = tokenId !== undefined ? ('qr' as const) : ('receipt_number' as const);
    const lookupValueMasked =
      input.qrPayload !== undefined
        ? `qr:…${input.qrPayload.slice(-6)}`
        : (input.receiptNumber ?? '');

    return this.deps.db.withPlatformTx(async (tx) => {
      const branch = await this.tenancy.branchIn(tx, branchId);
      if (!branch) throw new AppError('AUTH-005', { message: 'no such branch' });
      const base = {
        organisationId: branch.organisationId,
        branchId,
        checkerUserId: checker.user.id,
        exitDeviceId: checker.session.exitDeviceId ?? null,
        lookupMethod,
        lookupValueMasked,
        now,
      };
      const invalid = async (
        reason: InvalidReason,
        receipt?: {
          id: string;
          orderId: string;
          branchId: string;
          receiptNumber: string;
          issuedAt: Date;
          exitValidUntil: Date;
        },
        extra: { usedAt?: Date | null; itemCount?: number; paidAt?: Date | null } = {},
      ) => {
        const id = uuidv7(now.getTime());
        // RCPT-005 names the receipt's branch; only ever a branch of the checker's own store.
        const branchName =
          reason === 'other_branch' && receipt
            ? ((await this.tenancy.branchIn(tx, receipt.branchId))?.name ?? null)
            : null;
        await repo.insertCheck(tx, {
          ...base,
          id,
          orderId: receipt?.orderId ?? null,
          receiptId: receipt?.id ?? null,
          decision: 'invalid',
          invalidReason: reason,
          randomCheck: false,
          flagReasons: [],
          expectedWeightGrams: null,
          result: 'invalid',
        });
        await this.recorded(
          tx,
          { id, branchId, organisationId: branch.organisationId },
          'invalid',
          'invalid',
        );
        return {
          checkId: id,
          decision: 'invalid' as const,
          invalidReason: reason,
          usedAt: extra.usedAt?.toISOString() ?? null,
          branchName,
          randomCheck: false,
          largeBasket: false,
          expectedWeightGrams: null,
          weightRangeGrams: null,
          receipt: receipt
            ? {
                receiptNumber: receipt.receiptNumber,
                paidAt: (extra.paidAt ?? receipt.issuedAt).toISOString(),
                itemCount: extra.itemCount ?? 0,
                exitValidUntil: receipt.exitValidUntil.toISOString(),
              }
            : null,
          items: [],
        };
      };

      // Find the receipt: by the QR's token id, or by number at this branch.
      let receipt: Awaited<ReturnType<ReceiptsService['lockForExitByTokenIn']>>;
      if (tokenId !== undefined) {
        receipt = await this.deps.receipts.lockForExitByTokenIn(tx, tokenId);
      } else {
        const match = RECEIPT_NUMBER.exec(input.receiptNumber ?? '');
        const code = match?.[1];
        if (code === undefined) return invalid('not_found');
        if (code === branch.code) {
          receipt = await this.deps.receipts.lockForExitByNumberIn(
            tx,
            branchId,
            input.receiptNumber ?? '',
          );
        } else {
          const other = await this.tenancy.branchByCodeIn(tx, branch.organisationId, code);
          const elsewhere =
            other &&
            (await this.deps.receipts.lockForExitByNumberIn(
              tx,
              other.id,
              input.receiptNumber ?? '',
            ));
          return elsewhere ? invalid('other_branch', elsewhere) : invalid('not_found');
        }
      }
      if (!receipt || receipt.organisationId !== branch.organisationId) return invalid('not_found');
      if (receipt.branchId !== branchId || branchShort(receipt.branchId) !== branchShort(branchId))
        return invalid('other_branch', receipt);

      const order = await this.payments.orderForExitIn(tx, receipt.orderId);
      if (!order) return invalid('not_found');
      const summary = { itemCount: order.itemCount, paidAt: order.paidAt };
      if (REFUNDED.has(order.status)) return invalid('refunded', receipt, summary);
      if (!PAID.has(order.status)) return invalid('not_paid', receipt, summary);

      // A re-scan of a receipt with an open check at this branch resumes it (6.5).
      const open = await repo.openCheckOf(tx, order.id);
      if (open && open.branchId === branchId) return this.flaggedView(tx, open, receipt, order);

      if (receipt.exitTokenUsedAt !== null)
        return invalid('already_used', receipt, { ...summary, usedAt: receipt.exitTokenUsedAt });
      if (now > receipt.exitValidUntil) return invalid('expired', receipt, summary);

      const plan = await repo.planOf(tx, order.id);
      const checkId = uuidv7(now.getTime());
      // Single use (Q02): the claim is conditional, so of two scans at once only one wins.
      if (!(await this.deps.receipts.claimExitIn(tx, receipt.id, checkId, now)))
        return invalid('already_used', receipt, { ...summary, usedAt: now });

      const reasons = (plan?.reasons ?? []) as FlagReason[];
      const flagged = plan?.flagged ?? false;
      const flagNames = [
        ...new Set([...reasons.map((r) => r.rule), ...(plan?.randomCheck ? ['random'] : [])]),
      ];
      await repo.insertCheck(tx, {
        ...base,
        id: checkId,
        orderId: order.id,
        receiptId: receipt.id,
        decision: flagged ? 'flagged' : 'clear',
        invalidReason: null,
        randomCheck: plan?.randomCheck ?? false,
        flagReasons: flagNames,
        expectedWeightGrams: flagged ? (plan?.expectedWeightGrams ?? null) : null,
        result: flagged ? null : 'clear',
      });

      if (!flagged) {
        await this.payments.markExitedIn(tx, order, checker.user.id, now);
        await this.stars?.queueAwardIn(tx, order.id);
        await this.recorded(
          tx,
          { id: checkId, branchId, organisationId: branch.organisationId },
          'clear',
          'clear',
        );
        await this.trackCompleted(tx, order, checker, 'clear', [], false, now);
        return {
          checkId,
          decision: 'clear' as const,
          invalidReason: null,
          usedAt: null,
          branchName: null,
          randomCheck: false,
          largeBasket: false,
          expectedWeightGrams: null,
          weightRangeGrams: null,
          receipt: {
            receiptNumber: receipt.receiptNumber,
            paidAt: (order.paidAt ?? receipt.issuedAt).toISOString(),
            itemCount: order.itemCount,
            exitValidUntil: receipt.exitValidUntil.toISOString(),
          },
          items: order.items.map((i) => ({
            orderItemId: i.id,
            name: i.name,
            quantity: i.quantity,
            unitPriceKobo: i.unitPriceKobo,
            lineTotalKobo: i.lineTotalKobo,
            flagged: false,
            flagReason: null,
          })),
        };
      }

      // Which lines to look at: rule-flagged items; on a random check or after a recent
      // mismatch, every line.
      const everything =
        plan?.randomCheck === true || reasons.some((r) => r.rule === 'previous_mismatch');
      const byItem = new Map<string, string>();
      for (const r of reasons)
        if (r.orderItemId !== undefined && !byItem.has(r.orderItemId)) {
          const item = order.items.find((i) => i.id === r.orderItemId);
          byItem.set(
            r.orderItemId,
            r.rule === 'extra_checks'
              ? item?.checkLevel === 'extra'
                ? `Extra-checks category: ${item.categoryName}`
                : 'Extra-checks product'
              : 'Over the price threshold',
          );
        }
      await repo.insertItems(
        tx,
        order.items.map((i) => ({
          exitCheckId: checkId,
          orderItemId: i.id,
          organisationId: order.organisationId,
          flagged: everything || byItem.has(i.id),
          flagReason:
            byItem.get(i.id) ??
            (everything ? (plan?.randomCheck ? 'Random check' : 'Recent mismatch') : null),
        })),
      );
      await this.recorded(
        tx,
        { id: checkId, branchId, organisationId: branch.organisationId },
        'flagged',
        null,
      );
      const check = await repo.lockCheck(tx, checkId);
      if (!check) throw new Error('check missing after insert');
      return this.flaggedView(tx, check, receipt, order);
    });
  }

  private async flaggedView(
    tx: Tx,
    check: repo.CheckRow,
    receipt: { receiptNumber: string; issuedAt: Date; exitValidUntil: Date },
    order: {
      itemCount: number;
      paidAt: Date | null;
      items: {
        id: string;
        name: string;
        quantity: number;
        unitPriceKobo: number;
        lineTotalKobo: number;
      }[];
    },
  ) {
    const items = new Map((await repo.itemsOf(tx, check.id)).map((i) => [i.orderItemId, i]));
    const terms = await this.tenancy.exitTermsIn(tx, check.branchId, check.organisationId);
    const expected = check.expectedWeightGrams;
    const reasons = (check.flagReasons as string[] | null) ?? [];
    return {
      checkId: check.id,
      decision: 'flagged' as const,
      invalidReason: null,
      usedAt: null,
      branchName: null,
      randomCheck: check.randomCheck,
      largeBasket: reasons.includes('item_count') || reasons.includes('basket_value'),
      expectedWeightGrams: expected,
      weightRangeGrams:
        expected === null
          ? null
          : {
              min: Math.floor((expected * (10_000 - terms.weightToleranceBps)) / 10_000),
              max: Math.ceil((expected * (10_000 + terms.weightToleranceBps)) / 10_000),
            },
      receipt: {
        receiptNumber: receipt.receiptNumber,
        paidAt: (order.paidAt ?? receipt.issuedAt).toISOString(),
        itemCount: order.itemCount,
        exitValidUntil: receipt.exitValidUntil.toISOString(),
      },
      items: order.items.map((i) => ({
        orderItemId: i.id,
        name: i.name,
        quantity: i.quantity,
        unitPriceKobo: i.unitPriceKobo,
        lineTotalKobo: i.lineTotalKobo,
        flagged: items.get(i.id)?.flagged ?? false,
        flagReason: items.get(i.id)?.flagReason ?? null,
      })),
    };
  }

  /**
   * GET /v1/exit/checks/{id}: an open flagged check at the checker's branch, as the lookup returned
   * it, so the exit app can rebuild the checklist after a reload. Anything else is EXIT-003.
   */
  async getCheck(checker: Checker, checkId: string) {
    const branchId = this.branchOf(checker);
    return this.deps.db.withPlatformTx(async (tx) => {
      const check = await repo.checkById(tx, checkId);
      if (
        !check ||
        check.branchId !== branchId ||
        check.completedAt !== null ||
        check.orderId === null ||
        check.receiptId === null
      )
        throw noCheck();
      const receipt = await this.deps.receipts.forExitByIdIn(tx, check.receiptId);
      const order = await this.payments.orderForExitIn(tx, check.orderId);
      if (!receipt || !order) throw noCheck();
      return this.flaggedView(tx, check, receipt, order);
    });
  }

  // ---- weight and completion (EX-04–06, 6.5) -----------------------------------------------------

  private async openCheck(tx: Tx, checker: Checker, checkId: string) {
    const branchId = this.branchOf(checker);
    const check = await repo.lockCheck(tx, checkId);
    if (!check || check.branchId !== branchId || check.completedAt !== null) throw noCheck();
    return check;
  }

  async recordWeight(checker: Checker, checkId: string, actualWeightGrams: number) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const check = await this.openCheck(tx, checker, checkId);
      if (check.expectedWeightGrams === null || check.expectedWeightGrams <= 0)
        throw new AppError('SYS-400', {
          message: 'this check has no expected weight',
          details: { field: 'actualWeightGrams' },
        });
      const terms = await this.tenancy.exitTermsIn(tx, check.branchId, check.organisationId);
      const deltaBps = Math.round(
        ((actualWeightGrams - check.expectedWeightGrams) * 10_000) / check.expectedWeightGrams,
      );
      const within = Math.abs(deltaBps) <= terms.weightToleranceBps;
      await repo.recordWeight(tx, check.id, { actual: actualWeightGrams, deltaBps, within });
      // EX-04: outside the tolerance the whole basket is checked.
      if (!within) await repo.flagAllItems(tx, check.id);
      return { withinTolerance: within, deltaBps, requiresFullCheck: !within };
    });
  }

  async complete(
    checker: Checker,
    checkId: string,
    input: {
      result: 'match' | 'mismatch';
      tickedOrderItemIds: string[];
      mismatchReasons?: string[] | undefined;
      notes?: string | undefined;
    },
  ) {
    const reasons = [...new Set(input.mismatchReasons ?? [])];
    if (input.result === 'mismatch' && reasons.length === 0)
      throw new AppError('SYS-400', {
        message: 'a mismatch needs at least one reason',
        details: { field: 'mismatchReasons', reason: 'required' },
      });
    if (reasons.some((r) => !MISMATCH_REASONS.has(r)))
      throw new AppError('SYS-400', {
        message: 'unknown mismatch reason',
        details: { field: 'mismatchReasons' },
      });
    const now = this.now();
    const id = await this.deps.db.withPlatformTx(async (tx) => {
      const check = await this.openCheck(tx, checker, checkId);
      const items = await repo.itemsOf(tx, check.id);
      const ticked = new Set(input.tickedOrderItemIds);
      // 6.5: every flagged item must be ticked before the check can be completed.
      const missing = items.filter((i) => i.flagged && !ticked.has(i.orderItemId));
      if (missing.length > 0)
        throw new AppError('EXIT-007', {
          message: 'tick every flagged item first',
          details: { missingOrderItemIds: missing.map((i) => i.orderItemId) },
        });
      await repo.tickItems(
        tx,
        check.id,
        items.filter((i) => ticked.has(i.orderItemId)).map((i) => i.orderItemId),
        now,
      );
      const notes = input.notes?.trim();
      await repo.completeCheck(tx, check.id, {
        result: input.result,
        mismatchReasons: input.result === 'mismatch' ? reasons : [],
        notes: notes === undefined || notes === '' ? null : notes,
        completedAt: now,
        durationMs: now.getTime() - check.startedAt.getTime(),
      });
      if (check.orderId !== null) {
        const order = await this.payments.orderForExitIn(tx, check.orderId);
        if (order) {
          await this.payments.markExitedIn(tx, order, checker.user.id, now);
          // ST-01: a match earns stars; a mismatch does not.
          if (input.result === 'match') await this.stars?.queueAwardIn(tx, order.id);
          await this.trackCompleted(
            tx,
            order,
            checker,
            input.result,
            (check.flagReasons as string[] | null) ?? [],
            check.randomCheck,
            now,
          );
        }
      }
      await this.recorded(tx, check, 'flagged', input.result);
      if (input.result === 'mismatch') {
        this.deps.logger.info(
          { event: 'exit.mismatch', code: 'EXIT-006', checkId: check.id, reasons },
          'exit mismatch recorded',
        );
        // The manager's alert (dashboard now; email with the notification templates, M6).
        await this.deps.notifications.raiseAlertIn(
          tx,
          {
            scope: 'branch',
            organisationId: check.organisationId,
            branchId: check.branchId,
            severity: 'store',
            code: 'EXIT-006',
            title: 'Exit mismatch recorded',
            body: reasons.join(', '),
            linkPath: `/exit-log?check=${check.id}`,
            dedupeKey: `EXIT-006:${check.id}`,
          },
          now,
        );
      }
      return check.id;
    });
    return this.view(id);
  }

  /** exit.abandon_open_checks (every 5 min): flagged checks left open for 30 minutes. */
  async abandonOpenChecks() {
    const now = this.now();
    const abandoned = await this.deps.db.withPlatformTx(async (tx) => {
      const stale = await repo.staleOpenChecks(tx, new Date(now.getTime() - ABANDON_AFTER_MS));
      for (const c of stale)
        await repo.completeCheck(tx, c.id, {
          result: 'abandoned',
          mismatchReasons: [],
          notes: null,
          completedAt: now,
          durationMs: now.getTime() - c.startedAt.getTime(),
        });
      return stale.length;
    });
    if (abandoned > 0)
      this.deps.logger.info(
        { event: 'exit.checks_abandoned', count: abandoned },
        'open exit checks abandoned',
      );
    return abandoned;
  }

  // ---- views (EX-06, SD-05) -----------------------------------------------------------------------

  private toCheck(r: repo.LogRow) {
    return {
      id: r.id,
      branchId: r.branch_id,
      receiptNumber: r.receipt_number,
      decision: r.decision as 'clear' | 'flagged' | 'invalid',
      result: r.result as 'clear' | 'match' | 'mismatch' | 'invalid' | 'abandoned' | null,
      randomCheck: r.random_check,
      flagReasons: Array.isArray(r.flag_reasons) ? (r.flag_reasons as string[]) : [],
      expectedWeightGrams: r.expected_weight_grams,
      actualWeightGrams: r.actual_weight_grams,
      notes: r.notes,
      checkerName: r.checker_name,
      checkerId: r.checker_user_id,
      paidAt: r.paid_at === null ? null : new Date(r.paid_at).toISOString(),
      startedAt: new Date(r.started_at).toISOString(),
      completedAt: r.completed_at === null ? null : new Date(r.completed_at).toISOString(),
      durationMs: r.duration_ms,
      mismatchResolvedAt:
        r.mismatch_resolved_at === null ? null : new Date(r.mismatch_resolved_at).toISOString(),
      mismatchResolvedByName: r.mismatch_resolved_by_name,
      mismatchResolution: r.mismatch_resolution,
    };
  }

  private async view(checkId: string) {
    const row = await this.deps.db.withPlatformTx((tx) => repo.checkView(tx, checkId));
    if (!row) throw noCheck();
    return this.toCheck(row);
  }

  /** The exit checks of an order (chargeback evidence, PY-09), inside the caller's transaction. */
  async checksForOrderIn(tx: Tx, orderId: string) {
    return (await repo.checksOfOrder(tx, orderId)).map((r) => this.toCheck(r));
  }

  /** GET /v1/exit/shift-summary: this checker's checks since their session began. */
  async shiftSummary(checker: Checker) {
    const branchId = this.branchOf(checker);
    const since = checker.session.startedAt ?? new Date(this.now().getTime() - 12 * 3_600_000);
    const stats = await this.deps.db.withPlatformTx((tx) =>
      repo.shiftStats(tx, checker.user.id, branchId, since),
    );
    return {
      checks: stats?.checks ?? 0,
      flagged: stats?.flagged ?? 0,
      mismatches: stats?.mismatches ?? 0,
      invalid: stats?.invalid ?? 0,
      clear: stats?.clear ?? 0,
      medianPaymentToExitSeconds: stats?.median_seconds ?? null,
      startedAt: since.toISOString(),
    };
  }

  /**
   * POST /v1/store/exit-checks/{checkId}/resolve: a manager (their branches) or head office marks
   * a mismatch resolved with what was done. Closes its EXIT-006 alert; logged.
   */
  async resolveMismatch(actor: StaffIdentity, checkId: string, note: string) {
    const text = note.trim();
    if (text.length < 3 || text.length > 500)
      throw new AppError('SYS-400', {
        message: 'note must be 3–500 characters',
        details: { field: 'note' },
      });
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      const check = await repo.lockCheck(tx, checkId);
      const inScope =
        check !== undefined &&
        check.organisationId === actor.organisationId &&
        (actor.role === 'head_office_admin' || actor.branchIds.includes(check.branchId));
      if (!check || !inScope)
        throw new AppError('SYS-404', { message: 'no exit check with this id' });
      if (check.result !== 'mismatch')
        throw new AppError('SYS-409', {
          message: 'only a mismatch can be resolved',
          details: { result: check.result },
        });
      if (!(await repo.resolveMismatch(tx, check.id, { userId: actor.id, note: text, now })))
        throw new AppError('SYS-409', { message: 'this mismatch is already resolved' });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId: check.organisationId,
        branchId: check.branchId,
        action: 'exit.mismatch_resolve',
        targetType: 'exit_check',
        targetId: check.id,
        before: { mismatchResolvedAt: null },
        after: { mismatchResolvedAt: now.toISOString() },
        reason: text,
        requestId: currentRequestId() ?? null,
      });
      await this.deps.notifications.resolveAlertIn(tx, `EXIT-006:${check.id}`, now);
      // Live view refreshes on this event, so the row leaves Needs action straight away.
      await this.recorded(tx, check, 'flagged', 'mismatch');
    });
    return this.view(checkId);
  }

  /** The branches an exit log request covers: the one asked for, or all the person may see. */
  private async logBranches(actor: StaffIdentity, branchId: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005', { message: 'no organisation' });
    if (branchId !== undefined) {
      const branch = await this.deps.db.withPlatformTx((tx) => this.tenancy.branchIn(tx, branchId));
      const allowed =
        branch?.organisationId === organisationId &&
        (actor.role === 'head_office_admin' || actor.branchIds.includes(branchId));
      if (!allowed) throw new AppError('AUTH-005', { message: 'no access to this branch' });
      return [branchId];
    }
    if (actor.role === 'head_office_admin')
      return this.deps.db.withPlatformTx((tx) =>
        this.tenancy.branchIdsOfOrganisationIn(tx, organisationId),
      );
    return [...actor.branchIds];
  }

  /**
   * GET /v1/store/exit-checks/summary: the exit log's figures over a period, in total and per
   * checker, so the dashboard can page the log itself.
   */
  async logSummary(
    actor: StaffIdentity,
    query: {
      branchId?: string | undefined;
      from?: string | undefined;
      to?: string | undefined;
      checkerId?: string | undefined;
    },
  ) {
    const branchIds = await this.logBranches(actor, query.branchId);
    const from = queryDate(query.from, 'from');
    const to = queryDate(query.to, 'to');
    const filter = { branchIds, ...(from && { from }), ...(to && { to }) };
    const { checkerId } = query;
    return this.deps.db.withPlatformTx(async (tx) => {
      const [total, ...checkers] = await repo.logFigures(tx, filter);
      if (!total) throw new Error('the exit log figures have no total row');
      const fastest =
        checkerId === undefined
          ? []
          : await repo.fastestFlagged(tx, { ...filter, checkerId, limit: FASTEST_FLAGGED });
      return {
        total: logFigures(total),
        checkers: checkers.map((c) => ({
          id: c.checker_id ?? '',
          name: c.checker_name ?? '',
          figures: logFigures(c),
        })),
        fastestFlagged: fastest.map((r) => this.toCheck(r)),
      };
    });
  }

  /** GET /v1/store/exit-checks: the branch's (or head office's branches') exit log. */
  async checkLog(
    actor: StaffIdentity,
    query: {
      branchId?: string | undefined;
      from?: string | undefined;
      to?: string | undefined;
      result?: string | undefined;
      checkerId?: string | undefined;
      q?: string | undefined;
      cursor?: string | undefined;
      limit?: number | undefined;
    },
  ) {
    const branchIds = await this.logBranches(actor, query.branchId);
    let before: { startedAt: Date; id: string } | undefined;
    if (query.cursor !== undefined) {
      try {
        const { t, i } = JSON.parse(Buffer.from(query.cursor, 'base64url').toString()) as {
          t: string;
          i: string;
        };
        before = { startedAt: new Date(t), id: i };
        if (Number.isNaN(before.startedAt.getTime()) || !/^[0-9a-f-]{36}$/i.test(i))
          throw new Error();
      } catch {
        throw new AppError('SYS-400', { message: 'invalid cursor', details: { field: 'cursor' } });
      }
    }
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const from = queryDate(query.from, 'from');
    const to = queryDate(query.to, 'to');
    const rows =
      branchIds.length === 0
        ? []
        : await this.deps.db.withPlatformTx((tx) =>
            repo.checkLog(tx, {
              branchIds,
              ...(from && { from }),
              ...(to && { to }),
              ...(query.result !== undefined && { result: query.result }),
              ...(query.checkerId !== undefined && { checkerId: query.checkerId }),
              ...(query.q !== undefined && { q: query.q }),
              ...(before && { before }),
              limit: limit + 1,
            }),
          );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => this.toCheck(r)),
      nextCursor:
        rows.length > limit && last
          ? Buffer.from(
              JSON.stringify({ t: new Date(last.started_at).toISOString(), i: last.id }),
            ).toString('base64url')
          : null,
    };
  }

  // ---- events -------------------------------------------------------------------------------------

  /** SD-01: every check reaches the dashboard stream within seconds (delivered at commit). */
  private async recorded(
    tx: Tx,
    check: { id: string; branchId: string; organisationId: string },
    decision: 'clear' | 'flagged' | 'invalid',
    result: string | null,
  ) {
    const data = { checkId: check.id, branchId: check.branchId, decision, result };
    await publish(tx.$client, `branch:${check.branchId}`, 'exit.check_recorded', data);
    await publish(tx.$client, `org:${check.organisationId}`, 'exit.check_recorded', data);
  }

  private async trackCompleted(
    tx: Tx,
    order: {
      id: string;
      organisationId: string;
      branchId: string;
      paidAt: Date | null;
      sessionId: string | null;
    },
    checker: Checker,
    result: string,
    flagReasons: string[],
    random: boolean,
    now: Date,
  ) {
    await this.deps.analytics.track(
      tx,
      'exit_check_completed',
      {
        app: 'exit',
        userId: checker.user.id,
        organisationId: order.organisationId,
        branchId: order.branchId,
        sessionId: order.sessionId,
      },
      {
        result,
        flag_reasons: flagReasons.join(','),
        checker_id: checker.user.id,
        time_from_payment_s:
          order.paidAt === null
            ? null
            : Math.round((now.getTime() - order.paidAt.getTime()) / 1000),
        random,
      },
    );
  }

  // ---- exit phones (NF-26, EX-10) ------------------------------------------------------------------

  /**
   * POST /v1/exit/heartbeat, every 15 s from the exit app. A phone not registered at sign-in is
   * registered by its device token; coming back after being offline clears the alert.
   */
  async heartbeat(checker: Checker, deviceId: string | undefined) {
    const branchId = this.branchOf(checker);
    const organisationId = checker.user.organisationId ?? '';
    const now = this.now();
    await this.deps.db.withPlatformTx(async (tx) => {
      let device =
        checker.session.exitDeviceId !== undefined && checker.session.exitDeviceId !== null
          ? await repo.lockDevice(tx, checker.session.exitDeviceId)
          : undefined;
      if (!device && deviceId !== undefined)
        device = await repo.ensureDevice(tx, {
          organisationId,
          branchId,
          deviceId,
        });
      if (!device)
        throw new AppError('SYS-400', {
          message: 'an exit phone needs its device token',
          details: { header: 'X-Skipa-Device' },
        });
      await repo.heartbeat(tx, device.id, now);
      if (device.status === 'offline' && device.lastHeartbeatAt !== null) {
        const secondsOffline = Math.round(
          (now.getTime() - device.lastHeartbeatAt.getTime()) / 1000,
        );
        await this.deviceStatus(tx, device, 'online', secondsOffline);
        if (device.offlineAlertedAt !== null)
          await this.deps.notifications.resolveAlertIn(tx, `EXIT-004:${device.id}`, now);
      }
    });
  }

  /**
   * exit.heartbeat_monitor, every 15 s in the worker (one worker at a time): phones silent for 45 s
   * go offline on the dashboard; at 60 s, during the branch's opening hours and while a checker is
   * signed in on the phone, an EXIT-004 alert goes on the dashboard (no email: lead, 10 Dec 2026).
   * The alert closes when the phone reconnects, its checker signs out or hands over, or the branch
   * closes.
   */
  async monitorHeartbeats() {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      if (!(await repo.tryMonitorLock(tx))) return undefined;
      const quiet = await repo.markQuietOffline(tx, new Date(now.getTime() - OFFLINE_AFTER_MS));
      for (const d of quiet) await this.deviceStatus(tx, d, 'offline', null);

      let alerted = 0;
      for (const d of await repo.offlineToAlert(tx, new Date(now.getTime() - ALERT_AFTER_MS))) {
        await repo.markAlerted(tx, d.id, now);
        // Phones switched off at closing time are not an incident.
        if (!(await this.tenancy.branchOpenNowIn(tx, d.branchId, now))) continue;
        // Nobody signed in: the phone was put away, not lost mid-shift.
        if (!(await repo.hasSignedInChecker(tx, d.id, now))) continue;
        alerted++;
        const since = d.lastHeartbeatAt ?? now;
        this.deps.logger.warn(
          {
            event: 'exit.device_offline',
            code: 'EXIT-004',
            exitDeviceId: d.id,
            branchId: d.branchId,
          },
          'exit phone offline',
        );
        await this.deps.notifications.raiseAlertIn(
          tx,
          {
            scope: 'branch',
            organisationId: d.organisationId,
            branchId: d.branchId,
            severity: 'store',
            code: 'EXIT-004',
            title: `${d.label} is offline: checks are paused`,
            body: `No connection since ${formatWatTime(since)} (WAT)`,
            linkPath: '/exit-devices',
            dedupeKey: `EXIT-004:${d.id}`,
          },
          now,
        );
        await this.deps.analytics.track(
          tx,
          'exit_device_offline',
          { app: 'exit', organisationId: d.organisationId, branchId: d.branchId },
          {
            device_id: d.id,
            seconds_offline: Math.round((now.getTime() - since.getTime()) / 1000),
          },
        );
      }

      // Phones left offline at closing time: the alert has done its job for the day.
      const openNow = new Map<string, boolean>();
      for (const a of await repo.openOfflineAlerts(tx)) {
        let open = openNow.get(a.branch_id);
        if (open === undefined) {
          open = await this.tenancy.branchOpenNowIn(tx, a.branch_id, now);
          openNow.set(a.branch_id, open);
        }
        if (!open) await this.deps.notifications.resolveAlertIn(tx, a.dedupe_key, now);
      }
      return { offline: quiet.length, alerted };
    });
  }

  private async deviceStatus(
    tx: Tx,
    d: { id: string; organisationId: string; branchId: string; label: string },
    status: 'online' | 'offline',
    secondsOffline: number | null,
  ) {
    const data = { exitDeviceId: d.id, label: d.label, status };
    await publish(tx.$client, `branch:${d.branchId}`, 'exit.device_status', data);
    await publish(tx.$client, `org:${d.organisationId}`, 'exit.device_status', data);
    if (status === 'online')
      await this.deps.analytics.track(
        tx,
        'exit_device_online',
        { app: 'exit', organisationId: d.organisationId, branchId: d.branchId },
        { device_id: d.id, seconds_offline: secondsOffline },
      );
  }

  // ---- unusual checker patterns (EX-08, Q22: signals, never accusations) ------------------------

  /**
   * exit.checker_signals, 06:00 WAT: over the last 30 days of completed flagged checks, per checker
   * and branch: a mismatch rate under a third of the branch's (at least 100 flagged checks); a
   * median flagged check under 6 seconds (at least 20); large baskets completed without a weight
   * (at least 5, and a fifth of their large baskets).
   */
  async computeCheckerSignals() {
    const windowEnd = startOfWatDay(watDate(this.now()));
    const windowStart = new Date(windowEnd.getTime() - SIGNAL_WINDOW_DAYS * 86_400_000);
    return this.deps.db.withPlatformTx(async (tx) => {
      let created = 0;
      for (const s of await repo.checkerStats(tx, windowStart, windowEnd)) {
        const base = {
          organisationId: s.organisation_id,
          branchId: s.branch_id,
          userId: s.user_id,
          windowStart,
          windowEnd,
        };
        const branchRate = s.branch_flagged > 0 ? s.branch_mismatches / s.branch_flagged : 0;
        const rate = s.flagged > 0 ? s.mismatches / s.flagged : 0;
        if (s.flagged >= 100 && branchRate > 0 && rate < branchRate / 3)
          created += Number(
            await repo.insertSignal(tx, {
              ...base,
              signal: 'low_mismatch_rate',
              metrics: {
                flaggedChecks: s.flagged,
                mismatchRateBps: Math.round(rate * 10_000),
                branchMismatchRateBps: Math.round(branchRate * 10_000),
              },
            }),
          );
        if (s.flagged >= 20 && s.median_flagged_ms !== null && s.median_flagged_ms < 6_000)
          created += Number(
            await repo.insertSignal(tx, {
              ...base,
              signal: 'fast_flagged_checks',
              metrics: { flaggedChecks: s.flagged, medianDurationMs: s.median_flagged_ms },
            }),
          );
        if (s.large_not_weighed >= 5 && s.large_not_weighed * 5 >= s.large_baskets)
          created += Number(
            await repo.insertSignal(tx, {
              ...base,
              signal: 'large_basket_not_weighed',
              metrics: { largeBaskets: s.large_baskets, notWeighed: s.large_not_weighed },
            }),
          );
      }
      if (created > 0)
        this.deps.logger.info(
          { event: 'exit.checker_signals', created },
          'checker signals computed',
        );
      return created;
    });
  }

  /** GET /v1/store/exit-checks/signals: the latest signals for a branch (last 7 days' runs). */
  async checkerSignals(actor: StaffIdentity, branchId: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005', { message: 'no organisation' });
    const branchIds = await this.deps.db.withPlatformTx(async (tx) => {
      if (branchId === undefined)
        return actor.role === 'head_office_admin'
          ? this.tenancy.branchIdsOfOrganisationIn(tx, organisationId)
          : [...actor.branchIds];
      const branch = await this.tenancy.branchIn(tx, branchId);
      const allowed =
        branch?.organisationId === organisationId &&
        (actor.role === 'head_office_admin' || actor.branchIds.includes(branchId));
      if (!allowed) throw new AppError('AUTH-005', { message: 'no access to this branch' });
      return [branchId];
    });
    if (branchIds.length === 0) return [];
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.signalsOf(tx, branchIds, new Date(this.now().getTime() - 7 * 86_400_000)),
    );
    return rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      signal: r.signal,
      metrics: Object.fromEntries(
        SIGNAL_METRICS.flatMap((k) => {
          const v = r.metrics[k];
          return typeof v === 'number' ? [[k, Math.round(v)]] : [];
        }),
      ),
      windowEnd: new Date(r.window_end).toISOString(),
    }));
  }
}
