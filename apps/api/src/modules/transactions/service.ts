// Transactions (11.1, 11.3, SA-06, SD-02, SD-05, CS-01, ST-09, SH-30): receipt lists for stores and
// the super admin, the full trace of one sale (receipt, order, history, payment, exit checks, POS,
// refund, chargebacks, payout), the store's registered shoppers and the stores a shopper visited.
import { parseWatDate, startOfWatDay, addWatDays, TimeError, watDate } from '@skipa/domain/time';

import type { StaffIdentity } from '../../platform/auth.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { DisputesService } from '../disputes/service.ts';
import type { ExitService } from '../exit/service.ts';
import type { IdentityService } from '../identity/service.ts';
import type { PaymentsService } from '../payments/service.ts';
import type { ReceiptsService } from '../receipts/service.ts';
import type { RefundsService } from '../refunds/service.ts';
import type { TenancyService } from '../tenancy/service.ts';
import * as repo from './repo.ts';

const PAGE = 50;
const MAX_LIMIT = 100;
const STATUS_LABEL: Record<string, string> = {
  created: 'Order created',
  pending: 'Payment started',
  paid: 'Paid',
  failed: 'Payment failed',
  exited: 'Walked out',
  refund_requested: 'Refund requested',
  awaiting_head_office: 'Refund waiting for head office',
  refunded: 'Refunded',
  partially_refunded: 'Partly refunded',
  disputed: 'Chargeback opened',
  chargeback_won: 'Chargeback won',
  chargeback_lost: 'Chargeback lost',
};

export interface TransactionsDeps {
  db: Database;
  receipts: ReceiptsService;
  payments: PaymentsService;
  exit: ExitService;
  refunds: RefundsService;
  disputes: DisputesService;
  identity: IdentityService;
  tenancy: TenancyService;
  now?: (() => Date) | undefined;
}

type ListQuery = {
  q?: string;
  organisationId?: string;
  branchId?: string;
  status?: string;
  channel?: string;
  minKobo?: string;
  maxKobo?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: string;
};

function bad(field: string, message: string) {
  return new AppError('SYS-400', { message, details: { field } });
}

/**
 * What happened at the exit, for the list (gap 39): the check's result, "waiting" while a flagged
 * basket has not been checked, else nothing to show.
 */
function exitResultOf(r: {
  exitResult: string | null;
  flagged: boolean;
  status: string;
}): 'clear' | 'match' | 'mismatch' | 'invalid' | 'abandoned' | 'waiting' | null {
  if (r.exitResult !== null) return r.exitResult as 'clear';
  if (r.status === 'exited') return 'clear';
  return r.flagged && r.status === 'paid' ? 'waiting' : null;
}

export class TransactionsService {
  private readonly deps: TransactionsDeps;

  constructor(deps: TransactionsDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  // ---- lists (SD-05, 11.1) --------------------------------------------------------------------

  private filter(
    query: ListQuery,
    scope: { organisationId: string | null; branchIds: readonly string[] | null },
  ): repo.ReceiptFilter {
    const day = (field: string, value: string | undefined, next: boolean) => {
      if (value === undefined || value === '') return null;
      try {
        const d = parseWatDate(value);
        return startOfWatDay(next ? addWatDays(d, 1) : d);
      } catch (error) {
        if (error instanceof TimeError) throw bad(field, `${field} must be a date`);
        throw error;
      }
    };
    const amount = (field: string, value: string | undefined) => {
      if (value === undefined || value === '') return null;
      const n = Number(value);
      if (!Number.isSafeInteger(n) || n < 0) throw bad(field, `${field} is an amount in kobo`);
      return n;
    };
    let before: repo.ReceiptFilter['before'] = null;
    if (query.cursor) {
      try {
        const { t, i } = JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')) as {
          t: string;
          i: string;
        };
        const issuedAt = new Date(t);
        if (Number.isNaN(issuedAt.getTime()) || !/^[0-9a-f-]{36}$/.test(i))
          throw new Error('cursor');
        before = { issuedAt, id: i };
      } catch {
        throw bad('cursor', 'bad cursor');
      }
    }
    const limit = query.limit ? Number(query.limit) : PAGE;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
      throw bad('limit', 'limit is 1–100');
    return {
      ...scope,
      q: query.q?.trim() || null,
      ...searchTerms(query.q),
      status: query.status?.trim() || null,
      channel: query.channel?.trim() || null,
      minKobo: amount('minKobo', query.minKobo),
      maxKobo: amount('maxKobo', query.maxKobo),
      from: day('from', query.from, false),
      to: day('to', query.to, true),
      before,
      limit: limit + 1,
    };
  }

  private page(
    rows: Awaited<ReturnType<typeof repo.receipts>>,
    limit: number,
    labelOf?: (shopperId: string | null) => string,
  ) {
    const data = rows.slice(0, limit);
    const last = data.at(-1);
    return {
      data: data.map((r) => ({
        id: r.id,
        receiptNumber: r.receiptNumber,
        storeName: r.storeName,
        branchName: r.branchName,
        issuedAt: r.issuedAt.toISOString(),
        totalKobo: r.totalKobo,
        status: r.status as 'paid',
        itemCount: r.itemCount,
        ...(r.channel !== null && { channel: r.channel }),
        flagged: r.flagged,
        orderId: r.orderId,
        exitResult: exitResultOf(r),
        // Gap 82: a second charge for the same order, and the sale's posting to the POS.
        paymentState: r.chargedTwice ? ('charged_twice' as const) : ('confirmed' as const),
        posPostingStatus: (r.posStatus ?? 'none') as 'none',
        posAttempts: r.posAttempts,
        // The phone itself is never listed; stores get the label instead (lead, 7 Dec 2026), and
        // the super admin needs a grant to see more (RB-05).
        phoneMasked: null,
        ...(labelOf && { shopperLabel: labelOf(r.shopperId) }),
      })),
      nextCursor:
        rows.length > limit && last
          ? Buffer.from(JSON.stringify({ t: last.issuedAt.toISOString(), i: last.id })).toString(
              'base64url',
            )
          : null,
    };
  }

  /** GET /v1/admin/transactions: every store's receipts. */
  async adminList(query: ListQuery) {
    const filter = this.filter(query, {
      organisationId: query.organisationId?.trim() || null,
      branchIds: null,
    });
    const rows = await this.deps.db.withPlatformTx((tx) => repo.receipts(tx, filter));
    return this.page(rows, filter.limit - 1);
  }

  private storeScope(actor: StaffIdentity, branchId: string | undefined) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    if (branchId !== undefined && branchId !== '') {
      if (actor.role !== 'head_office_admin' && !actor.branchIds.includes(branchId))
        throw new AppError('AUTH-005', { message: 'not your branch' });
      return { organisationId, branchIds: [branchId] };
    }
    return {
      organisationId,
      branchIds: actor.role === 'head_office_admin' ? null : [...actor.branchIds],
    };
  }

  /** GET /v1/store/receipts (SD-05): the store's receipts, branch-scoped. */
  async storeList(actor: StaffIdentity, query: ListQuery) {
    const scope = this.storeScope(actor, query.branchId);
    const filter = this.filter(query, scope);
    const firstPage = query.cursor === undefined || query.cursor === '';
    const { rows, labelOf, totals } = await this.deps.db.withScopedTx(
      { organisationIds: [scope.organisationId] },
      async (tx) => {
        const found = await repo.receipts(tx, filter);
        return {
          rows: found,
          labelOf: await this.deps.identity.storeShopperLabelsIn(
            tx,
            scope.organisationId,
            found.map((r) => r.shopperId),
          ),
          totals: firstPage ? await repo.receiptTotals(tx, filter) : undefined,
        };
      },
    );
    return { ...this.page(rows, filter.limit - 1, labelOf), ...(totals && { totals }) };
  }

  // ---- traces (11.3, SA-06, SD-02, CS-01) -----------------------------------------------------

  private async traceIn(tx: Tx, orderId: string, receiptId: string) {
    const receipt = await this.deps.receipts.staffViewIn(tx, receiptId);
    const order = await this.deps.payments.staffOrderView(orderId);
    if (!receipt || !order) throw new AppError('SYS-404', { message: 'no such sale' });
    const payment = await repo.paidAttempt(tx, orderId);
    const history = await repo.history(tx, orderId);
    const { checkIn, cart } = await repo.checkInOf(tx, orderId);
    return {
      receipt,
      order,
      // Gap 83: the request that created the order, to find it in the API's logs.
      requestId: history.find((h) => h.requestId !== null)?.requestId ?? null,
      checkIn,
      cart,
      timeline: history.map((h) => ({
        at: h.at.toISOString(),
        label: STATUS_LABEL[h.toStatus] ?? h.toStatus,
        actor: h.actor,
        requestId: h.requestId,
      })),
      payment: {
        reference: payment?.reference ?? '',
        channel: payment?.channel ?? '',
        amountKobo: payment?.amountKobo ?? order.totalKobo,
        paystackFeesKobo: payment?.paystackFeesKobo ?? null,
        skipaFeeKobo: payment?.skipaFeeKobo ?? 0,
        cardBin: payment?.cardBin ?? null,
        cardLast4: payment?.cardLast4 ?? null,
      },
      exitChecks: await this.deps.exit.checksForOrderIn(tx, orderId),
      posPosting: await repo.salePosting(tx, orderId),
      refund: await this.deps.refunds.refundForOrderIn(tx, orderId),
      disputes: await this.deps.disputes.disputesOfOrderIn(tx, orderId),
      payout: await repo.payoutOf(tx, orderId),
    };
  }

  /** GET /v1/admin/orders/{orderId}/trace (11.3, SA-06). */
  async adminTrace(orderId: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const receiptId = await repo.receiptOfOrder(tx, orderId);
      if (receiptId === undefined)
        throw new AppError('SYS-404', { message: 'no receipt for this order' });
      return this.traceIn(tx, orderId, receiptId);
    });
  }

  /** GET /v1/store/receipts/{receiptId} (SD-02, CS-01): the store's own receipts only. */
  async storeTrace(actor: StaffIdentity, receiptId: string) {
    const organisationId = actor.organisationId;
    if (organisationId === null) throw new AppError('AUTH-005');
    return this.deps.db.withPlatformTx(async (tx) => {
      const scope = await repo.receiptScope(tx, receiptId);
      if (
        !scope ||
        scope.organisationId !== organisationId ||
        (actor.role !== 'head_office_admin' && !actor.branchIds.includes(scope.branchId))
      )
        throw new AppError('SYS-404', { message: 'no such receipt' });
      return this.traceIn(tx, scope.orderId, receiptId);
    });
  }

  // ---- shoppers (ST-09, SH-30) ----------------------------------------------------------------

  /**
   * GET /v1/store/shoppers (ST-09, Q12): registered shoppers by visits, with their stars here.
   * `starRange` is `min-max` or `min+`. Shoppers are named by first name and last initial.
   */
  async storeShoppers(
    actor: StaffIdentity,
    query: { cursor?: string; starRange?: string; branchId?: string },
  ) {
    const scope = this.storeScope(actor, query.branchId);
    let minStars: number | null = null;
    let maxStars: number | null = null;
    if (query.starRange) {
      // `10+` arrives as `10 ` when the + is not encoded: a lone number means that many or more.
      const m = /^(\d{1,4})(?:-(\d{1,4})|\+)?$/.exec(query.starRange.trim());
      if (!m) throw bad('starRange', 'starRange is like 5-9 or 10+');
      minStars = Number(m[1]);
      maxStars = m[2] === undefined ? null : Number(m[2]);
    }
    const offset = query.cursor
      ? Number(Buffer.from(query.cursor, 'base64url').toString('utf8'))
      : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw bad('cursor', 'bad cursor');
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.storeShoppers(tx, {
        organisationId: scope.organisationId,
        branchIds: scope.branchIds,
        minStars,
        maxStars,
        offset,
        limit: PAGE + 1,
      });
      const page = rows.slice(0, PAGE);
      // The page's figures and star chart, on the first page only (like receipt totals).
      const figures =
        offset === 0
          ? await repo.storeShopperFigures(tx, {
              organisationId: scope.organisationId,
              branchIds: scope.branchIds,
              now: this.now(),
              monthStart: `${watDate(this.now()).slice(0, 7)}-01`,
            })
          : undefined;
      const names = await this.deps.identity.shopperLabelsIn(
        tx,
        page.map((r) => r.shopperId),
      );
      return {
        data: page.map((r) => ({
          // A stable reference for this store that is not the shopper's internal id.
          shopperRef: `S-${r.shopperId.replace(/-/g, '').slice(-8).toUpperCase()}`,
          name: names.get(r.shopperId) ?? 'Shopper',
          visits: r.visits,
          stars: r.stars,
          lastVisitAt: r.lastVisitAt.toISOString(),
        })),
        nextCursor:
          rows.length > PAGE ? Buffer.from(String(offset + PAGE)).toString('base64url') : null,
        ...(figures && {
          summary: {
            shoppers: figures.shoppers,
            newThisWeek: figures.newThisWeek,
            repeat30dPct:
              figures.active30d === 0
                ? null
                : Math.round((figures.repeat30d * 100) / figures.active30d),
            starsIssuedThisMonth: figures.starsIssuedThisMonth,
            avgVisits90d:
              figures.active90d === 0
                ? null
                : Math.round((figures.visits90d * 10) / figures.active90d) / 10,
            byStars: figures.byStars,
          },
        }),
      };
    });
  }

  /** GET /v1/me/visited-stores (SH-30, D-14): where a registered shopper has paid. */
  async visitedStores(shopperId: string) {
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.visitedStores(tx, shopperId);
      const out = [];
      for (const r of rows) {
        const brand = await this.deps.tenancy.brandFor(tx, r.organisationId, r.storeName);
        out.push({
          organisationId: r.organisationId,
          storeName: r.storeName,
          logoUrl: brand.logoSquareUrl ?? null,
          lastVisitAt: r.lastVisitAt.toISOString(),
          lastBranchId: r.lastBranchId,
        });
      }
      return out;
    });
  }
}

/**
 * What else one search box can mean (gap 40, lead 8 Dec 2026): exactly 4 digits are also the end of
 * the shopper's phone number, matched against the masked number stores already see (never the full
 * number); a number, with or without ₦, commas and kobo, is also an amount in naira.
 */
export function searchTerms(q: string | undefined) {
  const text = (q ?? '').trim();
  const digits = text.replace(/\s/g, '');
  const phoneLast4 = /^\d{4}$/.test(digits) ? digits : null;
  const money = text.replace(/[\s,]/g, '').replace(/^(₦|ngn|n)/i, '');
  let qAmountKobo: number | null = null;
  if (/^\d{1,9}(\.\d{1,2})?$/.test(money)) {
    const kobo = Math.round(Number(money) * 100);
    if (kobo > 0) qAmountKobo = kobo;
  }
  return { phoneLast4, qAmountKobo };
}
