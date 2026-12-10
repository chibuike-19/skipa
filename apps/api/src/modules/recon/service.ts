// Reconciliation (PRD 12.4–12.5, PO-07, PO-08, PY-13, AD §6.8).
//
// `recon.fetch_settlements` (hourly 07:00–21:00 WAT) stores Paystack's payouts to each store's
// subaccount, line by line, and re-matches the days they cover. `recon.daily` (02:00 WAT for the
// day before, and again whenever a settlement arrives) matches every order paid that day three
// ways: receipt, POS sale and settlement line. What does not match becomes an item with a cause;
// what may still arrive waits (postings until the end of the next day, payouts 2 business days).
// A later run closes items that now match; people resolve the rest with a reason (12.4). Each run
// also writes the day's payout report: sales − Paystack fees − Skipa fee − chargebacks = payout.
// `recon.billing_monthly` (1st, 03:00 WAT) writes each store's statement for the month before:
// the fee its settled sales carried against Skipa's share Paystack split (SA-08).
import {
  billingStatus,
  matchOrder,
  payoutDueBy,
  payoutKobo,
  previousMonth,
  REFUND_RECORD_MS,
  type PostingState,
} from '@skipa/domain/recon';
import {
  addWatDays,
  parseWatDate,
  startOfWatDay,
  TimeError,
  watDate,
  watDayRange,
  type WatDate,
} from '@skipa/domain/time';

import type { PaystackApi, PaystackSettlementLine } from '../../integrations/paystack/types.ts';
import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { maskEmail, type PiiCrypto } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import type { PosService } from '../pos/service.ts';
import * as repo from './repo.ts';

const DAY_MS = 86_400_000;
/** How far back each hourly fetch looks for settlements (late or status changes). */
const SETTLEMENT_LOOKBACK_DAYS = 7;
/** Days the 02:00 run keeps re-matching while payouts are awaited or items are open. */
const RECHECK_DAYS = 14;
/** At most this many pages per list call (50 per page). */
const MAX_PAGES = 40;
const DEFAULT_DAYS = 14;
const PAGE_SIZE = 50;

export type ReconTrigger = 'schedule' | 'payout_arrived' | 'manual';

export interface ReconDeps {
  db: Database;
  queue: Enqueuer;
  paystack: PaystackApi;
  notifications: NotificationsService;
  identity: IdentityService;
  pos: PosService;
  crypto: PiiCrypto;
  logger: Logger;
  storeAppUrl: string;
  now?: () => Date;
}

const PAYOUT_CAUSES = new Set([
  'payout_missing',
  'payout_amount_mismatch',
  'fee_split_mismatch',
  'duplicate_charge',
  'unknown_settlement_line',
]);
const POS_CAUSES = new Set(['pos_missing', 'pos_amount_mismatch', 'price_mismatch']);
/** Causes fixed by sending the posting again (`retryPosting`). */
const RETRYABLE = new Set(['pos_missing', 'refund_not_posted']);

function alertCode(causes: Iterable<string>): 'RECON-002' | 'RECON-003' | 'RECON-004' {
  const all = [...causes];
  if (all.some((c) => PAYOUT_CAUSES.has(c))) return 'RECON-003';
  if (all.some((c) => POS_CAUSES.has(c))) return 'RECON-002';
  return 'RECON-004';
}

const isPostingState = (s: string | null): s is PostingState =>
  s !== null && ['pending', 'failed', 'exported', 'posted', 'confirmed', 'dead'].includes(s);

export class ReconService {
  private readonly deps: ReconDeps;
  private readonly now: () => Date;

  constructor(deps: ReconDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // ---- settlements (hourly 07:00–21:00 WAT) ------------------------------------------------------

  /**
   * recon.fetch_settlements: each subaccount's settlements of the last 7 days. New ones (or ones
   * whose status moved) are stored with their lines and the days they cover are matched again.
   * A failure for one store (RECON-001) is logged and alerted; the others still run.
   */
  async fetchSettlements() {
    const now = this.now();
    const from = new Date(now.getTime() - SETTLEMENT_LOOKBACK_DAYS * DAY_MS);
    // Paystack dates settlements at 00:00 UTC; just after midnight WAT that is still "tomorrow"
    // in UTC, so the window runs a day ahead to include today's.
    const to = new Date(now.getTime() + DAY_MS);
    const accounts = await this.deps.db.withPlatformTx((tx) => repo.subaccounts(tx));
    let stored = 0;
    for (const account of accounts) {
      try {
        stored += await this.fetchFor(account, from, to);
        // Fetching works again: "settlements could not be fetched" is over.
        await this.deps.db.withPlatformTx((tx) =>
          this.deps.notifications.resolveAlertIn(tx, `RECON-001:${account.organisationId}`, now),
        );
      } catch (error) {
        this.deps.logger.error(
          {
            event: 'recon.settlement_fetch_failed',
            code: 'RECON-001',
            organisation_id: account.organisationId,
            err: error,
          },
          'Paystack settlement fetch failed',
        );
        await this.deps.db.withPlatformTx((tx) =>
          this.deps.notifications.raiseAlertIn(
            tx,
            {
              scope: 'platform',
              organisationId: account.organisationId,
              branchId: null,
              severity: 'high',
              code: 'RECON-001',
              title: 'Paystack settlements could not be fetched',
              body: error instanceof Error ? error.message.slice(0, 300) : 'fetch failed',
              linkPath: `/organisations/${account.organisationId}`,
              dedupeKey: `RECON-001:${account.organisationId}`,
            },
            now,
          ),
        );
      }
    }
    return { stored };
  }

  private async fetchFor(
    account: { organisationId: string; subaccountCode: string },
    from: Date,
    to: Date,
  ) {
    let stored = 0;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const { settlements, pageCount } = await this.deps.paystack.listSettlements({
        subaccountCode: account.subaccountCode,
        from,
        to,
        page,
      });
      for (const s of settlements) {
        const lines: PaystackSettlementLine[] = [];
        for (let linePage = 1; linePage <= MAX_PAGES; linePage += 1) {
          const result = await this.deps.paystack.settlementTransactions(s.id, linePage);
          lines.push(...result.lines);
          if (linePage >= result.pageCount) break;
        }
        await this.deps.db.withPlatformTx(async (tx) => {
          const { id, changed } = await repo.upsertSettlement(tx, {
            organisationId: account.organisationId,
            paystackSettlementId: s.id,
            subaccountCode: account.subaccountCode,
            settlementDate: s.settlementDate,
            totalAmountKobo: s.totalAmountKobo,
            totalFeesKobo: s.totalFeesKobo,
            status: s.status,
            raw: s.raw,
            now: this.now(),
          });
          // Without a split from Paystack, Skipa's share is unknown: 0, so any fee shows up as a
          // fee_split_mismatch for people to look at.
          await repo.insertLines(
            tx,
            id,
            account.organisationId,
            lines.map((l) => ({
              reference: l.reference,
              amountKobo: l.amountKobo,
              paystackFeeKobo: l.feesKobo,
              skipaShareKobo: l.split?.skipaShareKobo ?? 0,
              subaccountShareKobo: l.split?.subaccountShareKobo ?? l.amountKobo - l.feesKobo,
            })),
          );
          if (!changed) return;
          stored += 1;
          for (const date of await repo.datesForSettlement(tx, id))
            await this.queueRunIn(tx, account.organisationId, date, 'payout_arrived');
        });
      }
      if (page >= pageCount) break;
    }
    return stored;
  }

  private async queueRunIn(tx: Tx, organisationId: string, date: string, trigger: ReconTrigger) {
    await this.deps.queue.enqueue(
      tx,
      'recon.daily',
      { organisationId, date, trigger },
      { singletonKey: `${organisationId}:${date}`, singletonSeconds: 60 },
    );
  }

  // ---- the daily match --------------------------------------------------------------------------

  /** recon.daily at 02:00 WAT: yesterday for every active store, and days still open. */
  async scheduleDaily() {
    const today = watDate(this.now());
    const yesterday = addWatDays(today, -1);
    const since = addWatDays(today, -RECHECK_DAYS);
    await this.deps.db.withPlatformTx(async (tx) => {
      const orgs = await repo.organisationsWithActivity(
        tx,
        watDayRange(yesterday, yesterday),
        yesterday,
      );
      for (const org of orgs) {
        const dates = new Set([yesterday, ...(await repo.datesToRecheck(tx, org, since))]);
        for (const date of dates) await this.queueRunIn(tx, org, date, 'schedule');
      }
    });
  }

  /**
   * Match one organisation's business day. Safe to repeat: items already raised are kept (and
   * closed if they now match); a manual resolution is never reopened.
   */
  async runDaily(organisationId: string, date: string, trigger: ReconTrigger) {
    const day = parseWatDate(date);
    const range = watDayRange(day, day);
    const now = this.now();
    // Postings get until the end of the next day (file mode: imported by 09:00).
    const posLate = now >= startOfWatDay(addWatDays(day, 2));
    const payoutLate = now >= startOfWatDay(addWatDays(payoutDueBy(day), 1));

    return this.deps.db.withPlatformTx(async (tx) => {
      const runId = await repo.insertRun(tx, { organisationId, businessDate: day, trigger, now });
      const found: repo.NewItem[] = [];

      const orders = await repo.ordersForDay(tx, organisationId, range);
      let matched = 0;
      let awaitingPayout = 0;
      for (const o of orders) {
        const m = matchOrder({
          totalKobo: o.totalKobo,
          platformFeeKobo: o.platformFeeKobo,
          hasReceipt: o.receiptNumber !== null,
          posting:
            isPostingState(o.postingStatus) && o.postingTotalKobo !== null
              ? { status: o.postingStatus, totalKobo: o.postingTotalKobo }
              : null,
          settlement:
            o.lineAmountKobo !== null
              ? { amountKobo: o.lineAmountKobo, skipaShareKobo: o.lineSkipaShareKobo ?? 0 }
              : null,
          posLate,
          payoutLate,
        });
        if (m.waiting.payout) awaitingPayout += 1;
        if (m.problems.length === 0 && !m.waiting.pos && !m.waiting.payout) matched += 1;
        for (const p of m.problems)
          found.push({
            branchId: o.branchId,
            subjectType: 'order',
            subjectId: o.id,
            receiptOk: m.receiptOk,
            posOk: m.posOk,
            paystackOk: m.paystackOk,
            cause: p.cause,
            detail: p.detail,
          });
      }

      // An approved refund not recorded as paid within 24 hours (AD §6.8).
      for (const r of await repo.unrecordedRefunds(tx, organisationId, range))
        if (now.getTime() - r.approvedAt.getTime() >= REFUND_RECORD_MS)
          found.push({
            branchId: r.branchId,
            subjectType: 'refund',
            subjectId: r.id,
            receiptOk: true,
            posOk: false,
            paystackOk: true,
            cause: 'refund_not_recorded',
            detail: 'Approved more than 24 hours ago and not recorded as paid',
          });

      // Refunds paid and chargebacks lost must reach the POS too (PO-04, PY-10).
      for (const g of await repo.givenBack(tx, organisationId, range)) {
        const status = g.postingStatus;
        const ok = status === 'posted' || status === 'confirmed';
        const waiting = status !== null && status !== 'dead' && !posLate;
        if (ok || waiting) continue;
        found.push({
          branchId: g.branchId,
          subjectType: g.subjectType,
          subjectId: g.id,
          receiptOk: true,
          posOk: false,
          paystackOk: true,
          cause: 'refund_not_posted',
          detail:
            g.subjectType === 'refund'
              ? 'The refund has not reached the POS'
              : 'The lost chargeback has not reached the POS',
        });
      }

      for (const s of await repo.duplicateCharges(tx, organisationId, range))
        found.push({
          branchId: s.branchId,
          subjectType: 'stray_charge',
          subjectId: s.id,
          receiptOk: true,
          posOk: true,
          paystackOk: false,
          cause: 'duplicate_charge',
          detail: `Paystack took a second payment (${s.reference}) for an order already paid`,
        });

      const unknown = await repo.unknownLines(tx, organisationId, day);
      const bySettlement = new Map<string, string[]>();
      for (const u of unknown)
        bySettlement.set(u.settlementId, [
          ...(bySettlement.get(u.settlementId) ?? []),
          u.reference,
        ]);
      for (const [settlementId, refs] of bySettlement)
        found.push({
          branchId: null,
          subjectType: 'settlement',
          subjectId: settlementId,
          receiptOk: false,
          posOk: false,
          paystackOk: true,
          cause: 'unknown_settlement_line',
          detail: `Paid out with no Skipa payment: ${refs.slice(0, 10).join(', ')}${refs.length > 10 ? ` and ${String(refs.length - 10)} more` : ''}`,
        });

      // Keep what is already raised; close what now matches; add what is new.
      const existing = await repo.itemsForDate(tx, organisationId, day);
      const foundKeys = new Set(found.map((f) => `${f.subjectType}:${f.subjectId}:${f.cause}`));
      const known = new Set(existing.map((e) => e.key));
      const fresh = found.filter((f) => !known.has(`${f.subjectType}:${f.subjectId}:${f.cause}`));
      await repo.insertItems(tx, runId, organisationId, fresh, now);
      await repo.closeMatched(
        tx,
        existing.filter((e) => e.status === 'open' && !foundKeys.has(e.key)).map((e) => e.id),
        now,
      );
      await this.deps.pos.closeDeadAlertIfHandledIn(tx, organisationId, now);
      const unmatchedOrders = new Set(
        found.filter((f) => f.subjectType === 'order').map((f) => f.subjectId),
      ).size;
      await repo.finishRun(tx, runId, {
        ordersTotal: orders.length,
        matched,
        unmatched: unmatchedOrders,
        now,
      });

      // The payout report (PO-08, PY-13).
      const salesKobo = orders.reduce((n, o) => n + o.totalKobo, 0);
      const paystackFeesKobo = orders.reduce(
        (n, o) => n + (o.lineFeeKobo ?? o.attemptFeesKobo ?? 0),
        0,
      );
      const skipaFeeKobo = orders.reduce((n, o) => n + o.platformFeeKobo, 0);
      const chargebacksKobo = await repo.chargebacksForDay(tx, organisationId, range);
      const payoutProblem = found.some((f) => PAYOUT_CAUSES.has(f.cause));
      const settlementIds = orders.flatMap((o) =>
        o.settlementId === null ? [] : [o.settlementId],
      );
      await repo.upsertPayoutReport(tx, {
        organisationId,
        settlementId: mostCommon(settlementIds),
        businessDate: day,
        receiptsCount: orders.length,
        salesKobo,
        paystackFeesKobo,
        skipaFeeKobo,
        chargebacksKobo,
        payoutKobo: payoutKobo({ salesKobo, paystackFeesKobo, skipaFeeKobo, chargebacksKobo }),
        refundsPaidByStoreKobo: await repo.refundsPaidForDay(tx, organisationId, range),
        status: payoutProblem ? 'mismatch' : awaitingPayout > 0 ? 'awaiting_payout' : 'tied',
        now,
      });

      const open = await repo.openItemCount(tx, organisationId, day);
      await this.alertIn(tx, organisationId, day, open, fresh);
      this.deps.logger.info(
        {
          event: 'recon.run_completed',
          organisation_id: organisationId,
          business_date: day,
          trigger,
          orders: orders.length,
          matched,
          new_items: fresh.length,
          open_items: open,
        },
        'reconciliation run completed',
      );
      return { runId, orders: orders.length, matched, newItems: fresh.length, openItems: open };
    });
  }

  /**
   * One alert per store and day while items are open (RECON-002/003/004): the dashboard, head
   * office by email the first time, and the super admin when money does not tie (RECON-003).
   */
  private async alertIn(
    tx: Tx,
    organisationId: string,
    date: WatDate,
    open: number,
    fresh: repo.NewItem[],
  ) {
    const now = this.now();
    const key = `recon:${organisationId}:${date}`;
    if (open === 0) {
      await this.deps.notifications.resolveAlertIn(tx, key, now);
      await this.deps.notifications.resolveAlertIn(tx, `${key}:platform`, now);
      return;
    }
    if (fresh.length === 0) return;
    const code = alertCode(fresh.map((f) => f.cause));
    const title = `${String(open)} reconciliation item${open === 1 ? '' : 's'} for ${date}`;
    const body =
      code === 'RECON-003'
        ? 'A payout does not match the receipts (amount, fee split or a payment Paystack took). Check the items.'
        : code === 'RECON-002'
          ? 'Sales are missing from your POS or differ from the receipts. Retry or resolve them.'
          : 'Refunds are not recorded as paid or not in your POS. Record or retry them.';
    const raised = await this.deps.notifications.raiseNewAlertIn(
      tx,
      {
        scope: 'organisation',
        organisationId,
        branchId: null,
        severity: 'high',
        code,
        title,
        body,
        linkPath: `/reconciliation?date=${date}`,
        dedupeKey: key,
      },
      now,
    );
    if (code === 'RECON-003')
      await this.deps.notifications.raiseAlertIn(
        tx,
        {
          scope: 'platform',
          organisationId,
          branchId: null,
          severity: 'high',
          code,
          title,
          body,
          linkPath: `/organisations/${organisationId}`,
          dedupeKey: `${key}:platform`,
        },
        now,
      );
    if (!raised) return;
    const link = `${this.deps.storeAppUrl.replace(/\/$/, '')}/reconciliation?date=${date}`;
    for (const admin of await this.deps.identity.headOfficeAdminsIn(tx, organisationId))
      await this.deps.notifications.sendAlertEmail(tx, {
        to: admin.email,
        destinationMasked: maskEmail(admin.email),
        templateKey: 'recon_items',
        priority: 'normal',
        params: { name: admin.name, title, detail: body, link },
        recipient: { type: 'user', id: admin.id },
        organisationId,
        related: { type: 'reconciliation', id: organisationId },
      });
  }

  // ---- store screens (PO-07, PO-08, 12.4) -------------------------------------------------------

  private organisationOf(actor: StaffIdentity): string {
    if (actor.organisationId === null)
      throw new AppError('AUTH-005', { message: 'store routes need an organisation' });
    if (actor.role !== 'store_manager' && actor.role !== 'head_office_admin')
      throw new AppError('AUTH-005', { message: 'store managers and head office only' });
    return actor.organisationId;
  }

  /** Branches the actor may see: null for head office (all). */
  private branchScope(actor: StaffIdentity, branchId: string | undefined): string[] | null {
    if (branchId !== undefined && branchId !== '') {
      if (actor.role !== 'head_office_admin' && !actor.branchIds.includes(branchId))
        throw new AppError('AUTH-005', { message: 'not your branch' });
      return [branchId];
    }
    return actor.role === 'head_office_admin' ? null : [...actor.branchIds];
  }

  private dateParam(field: string, value: string): WatDate {
    try {
      return parseWatDate(value);
    } catch (error) {
      if (error instanceof TimeError)
        throw new AppError('SYS-400', {
          message: `${field} must be a date like 2026-12-01`,
          details: { field },
        });
      throw error;
    }
  }

  /** GET /v1/store/reconciliation/days (default: the last 14 days). */
  async listDays(actor: StaffIdentity, query: { from?: string; to?: string; branchId?: string }) {
    const organisationId = this.organisationOf(actor);
    const today = watDate(this.now());
    const to = query.to ? this.dateParam('to', query.to) : today;
    const from = query.from ? this.dateParam('from', query.from) : addWatDays(to, 1 - DEFAULT_DAYS);
    let range;
    try {
      range = watDayRange(from, to);
    } catch (error) {
      if (error instanceof TimeError)
        throw new AppError('SYS-400', { message: error.message, details: { field: 'from' } });
      throw error;
    }
    const branches = this.branchScope(actor, query.branchId);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const rows = await repo.days(tx, organisationId, range, branches);
      return rows.map((d) => ({
        date: d.date,
        receipts: d.receipts,
        salesKobo: d.salesKobo,
        posSalesKobo: d.posSalesKobo,
        // The payout is the whole store's: shown only without a branch filter.
        payoutKobo: branches === null && d.reportStatus !== 'awaiting_payout' ? d.payoutKobo : null,
        unmatched: d.openItems,
        status:
          d.openItems > 0
            ? ('mismatch' as const)
            : d.allItems > 0
              ? ('resolved' as const)
              : d.reportStatus === 'tied'
                ? ('matched' as const)
                : ('awaiting_payout' as const),
      }));
    });
  }

  private itemOut(i: repo.ItemRow) {
    return {
      id: i.id,
      subjectType: i.subjectType,
      subjectId: i.subjectId,
      ...(i.reference !== null && { reference: i.reference }),
      ...(i.amountKobo !== null && { amountKobo: i.amountKobo }),
      cause: i.cause,
      detail: i.detail,
      status: i.status as 'open' | 'resolved',
      receiptOk: i.receiptOk,
      posOk: i.posOk,
      paystackOk: i.paystackOk,
      liability: (i.liability ?? null) as 'store' | 'skipa' | null,
      branchId: i.branchId,
      branchName: i.branchName,
      businessDate: i.businessDate,
    };
  }

  /** GET /v1/store/reconciliation/summary: the last 30 days, and Skipa's fees this month. */
  async summary(actor: StaffIdentity, query: { branchId?: string }) {
    const organisationId = this.organisationOf(actor);
    const branches = this.branchScope(actor, query.branchId);
    const now = this.now();
    const since = new Date(now.getTime() - 30 * 86_400_000);
    const monthStart = `${watDate(now).slice(0, 7)}-01`;
    const s = await this.deps.db.withScopedTx({ organisationIds: [organisationId] }, (tx) =>
      repo.summary(tx, organisationId, { branchIds: branches, since, monthStart }),
    );
    return {
      from: since.toISOString(),
      orders: s.orders,
      matchedFirstTime: s.orders - s.withItems,
      matchedFirstTimeBps:
        s.orders === 0 ? null : Math.floor(((s.orders - s.withItems) * 10_000) / s.orders),
      openItems: s.openItems,
      // The fee is the whole store's, as on the payout report: head office only.
      skipaFeesThisMonthKobo: actor.role === 'head_office_admin' ? s.skipaFeesKobo : null,
      month: monthStart.slice(0, 7),
    };
  }

  /** GET /v1/store/reconciliation/items: newest first, 50 per page. */
  async listItems(
    actor: StaffIdentity,
    query: { date?: string; status?: string; cursor?: string },
  ) {
    const organisationId = this.organisationOf(actor);
    const date = query.date ? this.dateParam('date', query.date) : null;
    if (query.status !== undefined && query.status !== 'open' && query.status !== 'resolved')
      throw new AppError('SYS-400', {
        message: 'status is open or resolved',
        details: { field: 'status' },
      });
    const before = query.cursor ? Buffer.from(query.cursor, 'base64url').toString('utf8') : null;
    if (before !== null && !/^[0-9a-f-]{36}$/.test(before))
      throw new AppError('SYS-400', { message: 'bad cursor', details: { field: 'cursor' } });
    const branches = this.branchScope(actor, undefined);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const rows = await repo.listItems(tx, organisationId, {
        date,
        status: query.status ?? null,
        before,
        branchIds: branches,
        limit: PAGE_SIZE + 1,
      });
      const page = rows.slice(0, PAGE_SIZE);
      const last = page.at(-1);
      return {
        data: page.map((i) => this.itemOut(i)),
        nextCursor:
          rows.length > PAGE_SIZE && last ? Buffer.from(last.id).toString('base64url') : null,
      };
    });
  }

  private async visibleItemIn(tx: Tx, actor: StaffIdentity, organisationId: string, id: string) {
    const found = await repo.item(tx, organisationId, id, true);
    // Managers act on their branches' items; organisation-wide ones are head office's.
    if (
      !found ||
      (actor.role !== 'head_office_admin' &&
        (found.branchId === null || !actor.branchIds.includes(found.branchId)))
    )
      throw new AppError('SYS-404', { message: 'no such item' });
    return found;
  }

  /** POST …/items/{itemId}/resolve (12.4, RB-04): closed by a person, with the reason logged. */
  async resolveItem(context: { actor: StaffIdentity; ip: string }, id: string, reason: string) {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    const text = reason.trim();
    if (text.length < 10)
      throw new AppError('SYS-400', {
        message: 'give a reason of at least 10 characters',
        details: { field: 'reason' },
      });
    const now = this.now();
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const found = await this.visibleItemIn(tx, actor, organisationId, id);
      if (found.status !== 'open')
        throw new AppError('SYS-409', { message: 'this item is already resolved' });
      await repo.resolveItem(tx, id, { reason: text, userId: actor.id, now });
      await repo.insertAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        organisationId,
        branchId: found.branchId,
        action: 'recon.item_resolve',
        targetType: 'reconciliation_item',
        targetId: id,
        before: { status: 'open', cause: found.cause },
        after: { status: 'resolved' },
        reason: text,
        requestId: currentRequestId() ?? null,
        ipHash: this.deps.crypto.lookupKey('ip', context.ip),
      });
      await this.deps.pos.closeDeadAlertIfHandledIn(tx, organisationId, now);
      if ((await repo.openItemCount(tx, organisationId, found.businessDate)) === 0) {
        const key = `recon:${organisationId}:${found.businessDate}`;
        await this.deps.notifications.resolveAlertIn(tx, key, now);
        await this.deps.notifications.resolveAlertIn(tx, `${key}:platform`, now);
      }
      return this.itemOut({ ...found, status: 'resolved' });
    });
  }

  /**
   * POST …/items/{itemId}/retry (PO-05): send the sale, refund or chargeback to the POS again now.
   * The item stays open until a later run sees it in the POS.
   */
  async retryItem(actor: StaffIdentity, id: string) {
    const organisationId = this.organisationOf(actor);
    await this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const found = await this.visibleItemIn(tx, actor, organisationId, id);
      if (found.status !== 'open' || !RETRYABLE.has(found.cause))
        throw new AppError('SYS-409', {
          message: 'only open POS items can be retried',
          details: { cause: found.cause },
        });
      const key =
        found.subjectType === 'order'
          ? `sale:${found.subjectId}`
          : found.subjectType === 'refund'
            ? `refund:${found.subjectId}`
            : `chargeback:${found.subjectId}`;
      const result = await this.deps.pos.retryPostingIn(tx, key);
      if (result !== 'queued')
        throw new AppError('SYS-409', {
          message:
            result === 'posted'
              ? 'it is already in the POS; the next run will close this item'
              : 'nothing was queued for the POS for this item',
          details: { posting: result },
        });
    });
  }

  // ---- monthly billing (SA-08) -----------------------------------------------------------------

  /**
   * recon.billing_monthly: every store's statement for a month (default: last month in WAT).
   * Safe to repeat. A fee that does not match the split raises RECON-005 for the super admin.
   */
  async billMonth(month?: string) {
    const first = month ?? previousMonth(watDate(this.now()));
    const day = this.dateParam('month', first);
    if (!day.endsWith('-01'))
      throw new AppError('SYS-400', {
        message: 'month starts on day 1',
        details: { field: 'month' },
      });
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.monthSettled(tx, day);
      let mismatches = 0;
      for (const r of rows) {
        const status = billingStatus({
          feeExpectedKobo: r.feeExpectedKobo,
          feeSplitKobo: r.feeSplitKobo,
          transactions: r.transactions,
          paymentsOff: r.paymentsOff,
        });
        await repo.upsertBillingStatement(tx, {
          organisationId: r.organisationId,
          month: day,
          settledSalesKobo: r.settledSalesKobo,
          feeRateBps: r.feeRateBps,
          feeExpectedKobo: r.feeExpectedKobo,
          feeSplitByPaystackKobo: r.feeSplitKobo,
          status,
          now,
        });
        const key = `RECON-005:${r.organisationId}:${day}`;
        if (status !== 'mismatch') {
          await this.deps.notifications.resolveAlertIn(tx, key, now);
          continue;
        }
        mismatches += 1;
        this.deps.logger.warn(
          {
            event: 'recon.billing_mismatch',
            code: 'RECON-005',
            organisation_id: r.organisationId,
            month: day,
            fee_expected_kobo: r.feeExpectedKobo,
            fee_split_kobo: r.feeSplitKobo,
          },
          'monthly fee does not match the Paystack split',
        );
        await this.deps.notifications.raiseAlertIn(
          tx,
          {
            scope: 'platform',
            organisationId: r.organisationId,
            branchId: null,
            severity: 'high',
            code: 'RECON-005',
            title: `Fee for ${day.slice(0, 7)} does not match the Paystack split`,
            body: `Expected ${naira(r.feeExpectedKobo)}, Paystack split ${naira(r.feeSplitKobo)} to Skipa over ${String(r.transactions)} payments.`,
            linkPath: `/billing?month=${day}`,
            dedupeKey: key,
          },
          now,
        );
      }
      this.deps.logger.info(
        { event: 'recon.billing_built', month: day, statements: rows.length, mismatches },
        'monthly billing statements built',
      );
      return { month: day, statements: rows.length, mismatches };
    });
  }

  /** GET /v1/admin/billing?month= (SA-08): 'YYYY-MM' or 'YYYY-MM-01'; default last month. */
  async listBilling(month: string | undefined) {
    let first: string = previousMonth(watDate(this.now()));
    if (month !== undefined && month !== '') {
      const text = /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : month;
      first = this.dateParam('month', text);
      if (!first.endsWith('-01'))
        throw new AppError('SYS-400', {
          message: 'month is like 2026-11',
          details: { field: 'month' },
        });
    }
    return this.deps.db.withPlatformTx((tx) => repo.billingStatementsFor(tx, first));
  }

  /** GET /v1/admin/reconciliation?date= (11.1): every store's day; default yesterday (WAT). */
  async platformDays(date: string | undefined) {
    const day =
      date === undefined || date === ''
        ? addWatDays(watDate(this.now()), -1)
        : this.dateParam('date', date);
    const rows = await this.deps.db.withPlatformTx((tx) =>
      repo.platformDay(tx, day, watDayRange(day, day)),
    );
    return rows.map((d) => ({
      date: day,
      organisationId: d.organisationId,
      storeName: d.storeName,
      receipts: d.receipts,
      salesKobo: d.salesKobo,
      posSalesKobo: d.posSalesKobo,
      payoutKobo:
        d.reportStatus !== null && d.reportStatus !== 'awaiting_payout' ? d.payoutKobo : null,
      unmatched: d.openItems,
      status:
        d.openItems > 0
          ? ('mismatch' as const)
          : d.allItems > 0
            ? ('resolved' as const)
            : d.reportStatus === 'tied'
              ? ('matched' as const)
              : ('awaiting_payout' as const),
    }));
  }

  /** GET /v1/admin/reconciliation/items (gap 88): unmatched items across stores, newest first. */
  async adminItems(query: {
    status?: string;
    organisationId?: string;
    cause?: string;
    cursor?: string;
  }) {
    if (query.status && query.status !== 'open' && query.status !== 'resolved')
      throw new AppError('SYS-400', {
        message: 'status is open or resolved',
        details: { field: 'status' },
      });
    const before = query.cursor ? Buffer.from(query.cursor, 'base64url').toString('utf8') : null;
    if (before !== null && !/^[0-9a-f-]{36}$/.test(before))
      throw new AppError('SYS-400', { message: 'bad cursor', details: { field: 'cursor' } });
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.listAllItems(tx, {
        organisationId: query.organisationId || null,
        status: query.status || null,
        cause: query.cause || null,
        before,
        limit: PAGE_SIZE + 1,
      });
      const page = rows.slice(0, PAGE_SIZE);
      const last = page.at(-1);
      return {
        data: page.map((i) => ({
          ...this.itemOut(i),
          organisationId: i.organisationId,
          storeName: i.storeName,
        })),
        nextCursor:
          rows.length > PAGE_SIZE && last ? Buffer.from(last.id).toString('base64url') : null,
      };
    });
  }

  /**
   * POST /v1/admin/reconciliation/run (gap 89): match a past day again now, for one store or every
   * store with sales or a payout that day. Queued like the 02:00 run; repeats within a minute are
   * one run. Safe to repeat: a manual resolution is never reopened.
   */
  async adminRun(
    context: { actor: StaffIdentity; ip: string },
    input: { date: string; organisationId?: string | null | undefined },
  ) {
    const day = this.dateParam('date', input.date);
    if (day >= watDate(this.now()))
      throw new AppError('SYS-400', {
        message: 'only a day that has ended can be matched',
        details: { field: 'date' },
      });
    const { actor } = context;
    return this.deps.db.withPlatformTx(async (tx) => {
      const organisationIds = input.organisationId
        ? [input.organisationId]
        : await repo.organisationsWithActivity(tx, watDayRange(day, day), day);
      for (const organisationId of organisationIds) {
        await this.queueRunIn(tx, organisationId, day, 'manual');
        await repo.insertAudit(tx, {
          actorId: actor.id,
          actorRole: actor.role,
          organisationId,
          branchId: null,
          action: 'recon.run',
          targetType: 'organisation',
          targetId: organisationId,
          before: null,
          after: { date: day, trigger: 'manual' },
          reason: null,
          requestId: currentRequestId() ?? null,
          ipHash: this.deps.crypto.lookupKey('ip', context.ip),
        });
      }
      return { date: day, queued: organisationIds.length };
    });
  }

  /** GET /v1/store/payouts/{date} (PO-08, PY-13). */
  async payoutReport(actor: StaffIdentity, date: string) {
    const organisationId = this.organisationOf(actor);
    const day = this.dateParam('date', date);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      const report = await repo.payoutReport(tx, organisationId, day);
      if (!report) throw new AppError('SYS-404', { message: 'no payout report for this day yet' });
      return report;
    });
  }
}

function naira(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function mostCommon(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = 0;
  for (const [v, n] of counts)
    if (n > bestCount) {
      best = v;
      bestCount = n;
    }
  return best;
}
