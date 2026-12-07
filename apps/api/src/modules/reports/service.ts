// Store and platform reports (PRD 13.3, 13.4, AN-08–10) and the loss programme for pilot stores
// (SD-07, CT-08, D-21, PRD 2.4): baselines, weekly stock-count loss per category, the loss report
// against baseline + margin, and the Monday 08:00 loss email to head office.
import { formatNaira, kobo } from '@skipa/domain/money';
import {
  definitionsFor,
  insightsFor,
  isMonday,
  lossStatus,
  ReportRangeError,
  reportRange,
  weekStartOf,
  type Granularity,
  type PlatformReport,
  type StoreReport,
} from '@skipa/domain/reports';
import {
  addWatDays,
  parseWatDate,
  TimeError,
  watDate,
  watDayRange,
  type WatDate,
} from '@skipa/domain/time';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import { maskEmail } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import type { IdentityService } from '../identity/service.ts';
import type { NotificationsService } from '../notifications/service.ts';
import { PLATFORM_EXTRAS, STORE_EXTRAS } from './breakdowns.ts';
import { lossEmail } from './loss-email.ts';
import * as repo from './repo.ts';

const LOSS_WEEKS = 8;
const DAY_MS = 86_400_000;
type Loaded = { points: repo.Point[]; totals: Record<string, unknown> };

const STORE: Record<StoreReport, (tx: Tx, s: repo.Scope, w: repo.Window) => Promise<Loaded>> = {
  traffic: repo.traffic,
  funnel: repo.funnel,
  sales: repo.sales,
  products: repo.products,
  exit_loss: repo.exitLoss,
  payments: repo.payments,
  shoppers: repo.shoppers,
  support: repo.support,
};

const PLATFORM: Record<PlatformReport, (tx: Tx, w: repo.Window) => Promise<Loaded>> = {
  growth: repo.growth,
  engagement: repo.engagement,
  conversion: repo.conversion,
  revenue: repo.revenue,
  product_health: repo.productHealth,
  store_comparison: repo.storeComparison,
  skipa_home: repo.skipaHome,
  loss: repo.platformLoss,
};

/** The series each report always has (zero-filled), so charts keep their shape. */
const KEYS: Record<StoreReport | PlatformReport, readonly string[]> = {
  traffic: ['sessions', 'visitors'],
  funnel: ['sessions', 'scanned', 'checkout', 'paid', 'exited'],
  sales: ['receipts', 'sales_kobo'],
  products: ['items_sold'],
  exit_loss: ['checks', 'flagged', 'random', 'mismatches'],
  payments: ['succeeded', 'failed'],
  shoppers: ['registered', 'guest'],
  support: ['tickets', 'resolved'],
  growth: ['devices', 'registrations'],
  engagement: ['sessions', 'visitors'],
  conversion: ['sessions', 'paid'],
  revenue: ['sales_kobo', 'skipa_fee_kobo'],
  product_health: ['succeeded', 'failed', 'posting_failures', 'exit_offline'],
  store_comparison: [],
  skipa_home: ['home_views', 'searches', 'store_switches'],
  loss: ['mismatches', 'loss_kobo'],
};

/** Basis points as a percentage with two decimals: 512 → "5.12%". */
function percent(bps: number): string {
  return `${String(Math.trunc(bps / 100))}.${String(Math.abs(bps) % 100).padStart(2, '0')}%`;
}

/** Every bucket label in the range, as the SQL writes them. */
export function bucketsOf(from: WatDate, to: WatDate, granularity: Granularity): string[] {
  const out: string[] = [];
  if (granularity === 'week') {
    for (let d = weekStartOf(from); d <= to; d = addWatDays(d, 7)) out.push(d);
    return out;
  }
  for (let d = from; d <= to; d = addWatDays(d, 1)) {
    if (granularity === 'day') out.push(d);
    else for (let h = 0; h < 24; h += 1) out.push(`${d}T${String(h).padStart(2, '0')}:00`);
  }
  return out;
}

/** Series per key over every bucket (missing ones are 0), and additive totals per key. */
function shape(report: StoreReport | PlatformReport, loaded: Loaded, buckets: readonly string[]) {
  const keys = [...new Set([...KEYS[report], ...loaded.points.map((p) => p.key)])];
  const at = new Map(loaded.points.map((p) => [`${p.key}|${p.x}`, p.y]));
  const series = keys.map((key) => ({
    key,
    points: buckets.map((x) => ({ x, y: at.get(`${key}|${x}`) ?? 0 })),
  }));
  const sums = Object.fromEntries(
    series.map((s) => [s.key, s.points.reduce((n, p) => n + p.y, 0)]),
  );
  return { series, totals: { ...sums, ...loaded.totals, ...derived(report, sums) } };
}

function ratio(a: number | undefined, b: number | undefined): number | null {
  return a === undefined || b === undefined || b === 0
    ? null
    : Math.round((a / b) * 10_000) / 10_000;
}

/** Rates computed from the totals (never averaged across buckets). */
function derived(report: string, t: Record<string, number>): Record<string, number | null> {
  switch (report) {
    case 'sales':
      return {
        avg_basket_kobo: t.receipts ? Math.round((t.sales_kobo ?? 0) / t.receipts) : null,
      };
    case 'exit_loss':
      return { mismatch_rate: ratio(t.mismatches, t.checks) };
    case 'payments':
    case 'product_health':
      return { success_rate: ratio(t.succeeded, (t.succeeded ?? 0) + (t.failed ?? 0)) };
    case 'conversion':
      return { conversion_rate: ratio(t.paid, t.sessions) };
    case 'funnel':
      return { conversion_rate: ratio(t.paid, t.sessions) };
    default:
      return {};
  }
}

export interface ReportsDeps {
  db: Database;
  queue: Enqueuer;
  notifications: NotificationsService;
  identity: IdentityService;
  logger: Logger;
  storeAppUrl: string;
  now?: (() => Date) | undefined;
}

export class ReportsService {
  private readonly deps: ReportsDeps;

  constructor(deps: ReportsDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  private range(query: { from?: string; to?: string; granularity?: string }) {
    try {
      return reportRange(query, watDate(this.now()));
    } catch (error) {
      if (error instanceof ReportRangeError)
        throw new AppError('SYS-400', { message: error.message, details: { field: error.field } });
      throw error;
    }
  }

  private window(r: { from: WatDate; to: WatDate; granularity: Granularity }): repo.Window {
    const { start, endExclusive } = watDayRange(r.from, r.to);
    return { start, endExclusive, granularity: r.granularity };
  }

  private organisationOf(actor: StaffIdentity) {
    if (actor.organisationId === null) throw new AppError('AUTH-005');
    return actor.organisationId;
  }

  private branchScope(actor: StaffIdentity, branchId: string | undefined) {
    if (branchId !== undefined && branchId !== '') {
      if (actor.role !== 'head_office_admin' && !actor.branchIds.includes(branchId))
        throw new AppError('AUTH-005', { message: 'not your branch' });
      return [branchId];
    }
    return actor.role === 'head_office_admin' ? null : [...actor.branchIds];
  }

  /** GET /v1/store/analytics/{report} (13.3): the store's own figures, branch-scoped. */
  async storeReport(
    actor: StaffIdentity,
    report: StoreReport,
    query: { from?: string; to?: string; branchId?: string; granularity?: string },
  ) {
    const organisationId = this.organisationOf(actor);
    const r = this.range(query);
    const branchIds = this.branchScope(actor, query.branchId);
    const scope = { organisationId, branchIds };
    const before = this.previous(r);
    const { loaded, previous } = await this.deps.db.withScopedTx(
      { organisationIds: [organisationId] },
      async (tx) => {
        const base = await STORE[report](tx, scope, this.window(r));
        const extras = await STORE_EXTRAS[report](tx, scope, this.window(r));
        if (Array.isArray(extras.comments)) {
          // Gap 58 (lead, 7 Dec 2026): who wrote it, by the store label rule.
          const comments = extras.comments as { shopperId: string | null }[];
          const label = await this.deps.identity.storeShopperLabelsIn(
            tx,
            organisationId,
            comments.map((c) => c.shopperId),
          );
          extras.comments = comments.map(({ shopperId, ...c }) => ({
            ...c,
            shopperLabel: label(shopperId),
          }));
        }
        return {
          loaded: { points: base.points, totals: { ...base.totals, ...extras } },
          previous: await STORE[report](tx, scope, this.window(before)),
        };
      },
    );
    return this.respond(report, r, before, loaded, previous, query.branchId ?? null);
  }

  /** The period of the same length just before (for "What stands out", gap 60). */
  private previous(r: { from: WatDate; to: WatDate; granularity: Granularity }) {
    const days = this.days(r);
    return { ...r, from: addWatDays(r.from, -days), to: addWatDays(r.from, -1) };
  }

  private days(r: { from: WatDate; to: WatDate }) {
    return Math.round((Date.parse(r.to) - Date.parse(r.from)) / DAY_MS) + 1;
  }

  private respond(
    report: StoreReport | PlatformReport,
    r: { from: WatDate; to: WatDate; granularity: Granularity },
    before: { from: WatDate; to: WatDate; granularity: Granularity },
    loaded: Loaded,
    previous: Loaded,
    branchId: string | null,
  ) {
    const shaped = shape(report, loaded, bucketsOf(r.from, r.to, r.granularity));
    const was = shape(report, previous, bucketsOf(before.from, before.to, before.granularity));
    return {
      report,
      from: r.from,
      to: r.to,
      branchId,
      ...shaped,
      definitions: definitionsFor([...Object.keys(shaped.totals)]),
      insights: insightsFor(report, shaped.totals, was.totals, this.days(r)),
    };
  }

  /** GET /v1/admin/analytics/{report} (13.4): across every store, by day. */
  async platformReport(report: PlatformReport, query: { from?: string; to?: string }) {
    const r = this.range({ ...query, granularity: 'day' });
    const before = this.previous(r);
    const { loaded, previous } = await this.deps.db.withPlatformTx(async (tx) => {
      const base = await PLATFORM[report](tx, this.window(r));
      const extras = (await PLATFORM_EXTRAS[report]?.(tx, this.window(r))) ?? {};
      if (report === 'growth')
        extras.registered_shoppers = await this.deps.identity.registeredShopperCountIn(tx);
      if (report === 'loss') Object.assign(extras, await this.platformLossCategories(tx, r.to));
      return {
        loaded: { points: base.points, totals: { ...base.totals, ...extras } },
        previous: await PLATFORM[report](tx, this.window(before)),
      };
    });
    return this.respond(report, r, before, loaded, previous, null);
  }

  /**
   * Gap 95: every pilot store's categories for the last full week up to `to`, as on the store loss
   * report, with the store's name.
   */
  private async platformLossCategories(tx: Tx, to: WatDate) {
    const sunday = addWatDays(weekStartOf(to), 6) === to;
    const week = sunday ? weekStartOf(to) : addWatDays(weekStartOf(to), -7);
    const rows = await repo.lossRows(tx, { organisationId: null, branchIds: null }, week, week);
    const storeOf = new Map(rows.map((x) => [x.branchId, x.organisationName]));
    const shaped = this.lossShape(rows, week, week);
    return {
      lossWeekStart: week,
      categories: shaped.totals.categories.map((c) => ({
        storeName: storeOf.get(c.branchId) ?? null,
        ...c,
      })),
    };
  }

  // ---- loss (pilot stores: SD-07, CT-08, D-21) ----------------------------------------------------

  private async pilotIn(tx: Tx, organisationId: string, categoryId: string | null) {
    const context = await repo.lossContext(tx, organisationId, categoryId);
    // CS-07: baselines and the loss report are for pilot stores only; paid stores never see them.
    if (context?.plan !== 'pilot')
      throw new AppError('AUTH-005', { message: 'the loss programme is for pilot stores' });
    if (categoryId !== null && !context.categoryOk)
      throw new AppError('SYS-400', {
        message: 'no such category',
        details: { field: 'categoryId' },
      });
  }

  private date(field: string, value: string): WatDate {
    try {
      return parseWatDate(value);
    } catch (error) {
      if (error instanceof TimeError)
        throw new AppError('SYS-400', { message: `${field} must be a date`, details: { field } });
      throw error;
    }
  }

  /** POST /v1/store/baselines (CT-08): the category's loss before Skipa. Audited. */
  async recordBaseline(
    context: { actor: StaffIdentity },
    input: {
      branchId: string;
      categoryId: string;
      periodStart: string;
      periodEnd: string;
      salesKobo: number;
      lossKobo: number;
      agreedMarginBps?: number | undefined;
    },
  ) {
    const { actor } = context;
    const organisationId = this.organisationOf(actor);
    this.branchScope(actor, input.branchId);
    const start = this.date('periodStart', input.periodStart);
    const end = this.date('periodEnd', input.periodEnd);
    if (end < start)
      throw new AppError('SYS-400', {
        message: 'the period ends before it starts',
        details: { field: 'periodEnd' },
      });
    const margin = input.agreedMarginBps ?? 300;
    if (!Number.isInteger(margin) || margin < 0 || margin > 2_000)
      throw new AppError('SYS-400', {
        message: 'agreedMarginBps is 0–2000',
        details: { field: 'agreedMarginBps' },
      });
    await this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      await this.pilotIn(tx, organisationId, input.categoryId);
      await repo.insertBaseline(tx, {
        organisationId,
        branchId: input.branchId,
        categoryId: input.categoryId,
        periodStart: start,
        periodEnd: end,
        salesKobo: input.salesKobo,
        lossKobo: input.lossKobo,
        agreedMarginBps: margin,
        recordedBy: actor.id,
      });
    });
    this.deps.logger.info(
      {
        event: 'loss.baseline_recorded',
        organisation_id: organisationId,
        request_id: currentRequestId(),
      },
      'loss baseline recorded',
    );
    return { ...input, periodStart: start, periodEnd: end, agreedMarginBps: margin };
  }

  /**
   * POST /v1/store/loss-counts (SD-07): the week's stock-count loss for a category. Skipa's sales of
   * that category that week are taken from the receipts. One count per branch, category and week
   * (409 for a second).
   */
  async recordLossCount(
    actor: StaffIdentity,
    input: { branchId: string; categoryId: string; weekStart: string; lossKobo: number },
  ) {
    const organisationId = this.organisationOf(actor);
    this.branchScope(actor, input.branchId);
    const week = this.date('weekStart', input.weekStart);
    if (!isMonday(week))
      throw new AppError('SYS-400', {
        message: 'weekStart is a Monday',
        details: { field: 'weekStart' },
      });
    if (week > weekStartOf(watDate(this.now())))
      throw new AppError('SYS-400', {
        message: 'that week has not started',
        details: { field: 'weekStart' },
      });
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      await this.pilotIn(tx, organisationId, input.categoryId);
      const skipaSalesKobo = await repo.skipaSales(
        tx,
        input.branchId,
        input.categoryId,
        watDayRange(week, addWatDays(week, 6)),
      );
      const created = await repo.insertCount(tx, {
        organisationId,
        branchId: input.branchId,
        categoryId: input.categoryId,
        weekStart: week,
        skipaSalesKobo,
        lossKobo: input.lossKobo,
        source: 'store_entry',
        recordedBy: actor.id,
      });
      if (!created)
        throw new AppError('SYS-409', {
          message: 'this week is already counted for that category',
        });
      return {
        branchId: input.branchId,
        categoryId: input.categoryId,
        weekStart: week,
        lossKobo: input.lossKobo,
      };
    });
  }

  /**
   * GET /v1/store/loss-report (SD-07, D-21): each branch and category's loss rate for the week
   * (default: last full week) against baseline + margin, with the last 8 weeks as series.
   */
  async lossReport(actor: StaffIdentity, query: { weekStart?: string }) {
    const organisationId = this.organisationOf(actor);
    const lastFull = addWatDays(weekStartOf(watDate(this.now())), -7);
    const week = query.weekStart ? this.date('weekStart', query.weekStart) : lastFull;
    if (!isMonday(week))
      throw new AppError('SYS-400', {
        message: 'weekStart is a Monday',
        details: { field: 'weekStart' },
      });
    const first = addWatDays(week, -7 * (LOSS_WEEKS - 1));
    const branchIds = this.branchScope(actor, undefined);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, async (tx) => {
      await this.pilotIn(tx, organisationId, null);
      const rows = await repo.lossRows(tx, { organisationId, branchIds }, first, week);
      return this.lossShape(rows, first, week);
    });
  }

  private lossShape(
    rows: Awaited<ReturnType<typeof repo.lossRows>>,
    first: WatDate,
    week: WatDate,
  ) {
    const weeks = bucketsOf(first, week, 'week');
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const key = `${r.branchId}|${r.categoryId}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const series = [];
    const categories = [];
    for (const group of groups.values()) {
      const head = group[0];
      if (!head) continue;
      const byWeek = new Map(group.map((g) => [g.weekStart, g]));
      const label = `${head.branchName} · ${head.categoryName}`;
      series.push({
        key: label,
        points: weeks.map((x) => {
          const c = byWeek.get(x);
          const s =
            c !== undefined && c.lossKobo !== null && c.skipaSalesKobo !== null
              ? lossStatus({
                  count: { lossKobo: c.lossKobo, skipaSalesKobo: c.skipaSalesKobo },
                  baseline: head.baseline,
                })
              : null;
          return { x, y: s?.rateBps ?? 0 };
        }),
      });
      const current = byWeek.get(week);
      const status = lossStatus({
        count:
          current !== undefined && current.lossKobo !== null && current.skipaSalesKobo !== null
            ? { lossKobo: current.lossKobo, skipaSalesKobo: current.skipaSalesKobo }
            : null,
        baseline: head.baseline,
      });
      categories.push({
        branchId: head.branchId,
        branchName: head.branchName,
        categoryId: head.categoryId,
        categoryName: head.categoryName,
        lossKobo: current?.lossKobo ?? null,
        skipaSalesKobo: current?.skipaSalesKobo ?? null,
        lossRateBps: status.rateBps,
        allowedBps: status.allowedBps,
        status: status.status,
      });
    }
    return {
      report: 'loss',
      from: first,
      to: addWatDays(week, 6),
      branchId: null,
      series,
      totals: {
        weekStart: week,
        categories,
        over: categories.filter((c) => c.status === 'over').length,
      },
      definitions: definitionsFor(['loss_kobo', 'loss_rate_bps', 'allowed_bps']),
    };
  }

  /** reports.weekly_loss (Mon 08:00 WAT, pilot stores): last week's loss report to head office. */
  async scheduleWeeklyLoss() {
    await this.deps.db.withPlatformTx(async (tx) => {
      for (const organisationId of await repo.pilotOrganisations(tx))
        await this.deps.queue.enqueue(
          tx,
          'reports.weekly_loss',
          { organisationId },
          { singletonKey: `${organisationId}:${watDate(this.now())}`, singletonSeconds: 3_600 },
        );
    });
  }

  async sendWeeklyLoss(organisationId: string) {
    const week = addWatDays(weekStartOf(watDate(this.now())), -7);
    const first = addWatDays(week, -7 * (LOSS_WEEKS - 1));
    return this.deps.db.withPlatformTx(async (tx) => {
      const rows = await repo.lossRows(tx, { organisationId, branchIds: null }, first, week);
      const report = this.lossShape(rows, first, week);
      const counted = report.totals.categories.filter((c) => c.lossKobo !== null);
      if (counted.length === 0) return 0;
      const lines = report.totals.categories
        .map((c) => {
          const rate = c.lossRateBps === null ? 'not counted yet' : percent(c.lossRateBps);
          const allowed =
            c.allowedBps === null ? 'no baseline' : `allowed ${percent(c.allowedBps)}`;
          const loss = c.lossKobo === null ? '' : ` (${formatNaira(kobo(c.lossKobo))})`;
          return `${c.branchName} · ${c.categoryName}: ${rate}${loss}, ${allowed}${c.status === 'over' ? ' · over its allowance' : ''}`;
        })
        .join('\n');
      const thisWeek = rows.filter((r) => r.weekStart === week || r.weekStart === null);
      // Every branch and category once, with this week's count when there is one.
      const byKey = new Map<string, (typeof rows)[number]>();
      for (const r of rows) {
        const key = `${r.branchId}|${r.categoryId}`;
        if (!byKey.has(key)) byKey.set(key, { ...r, lossKobo: null, skipaSalesKobo: null });
      }
      for (const r of thisWeek)
        if (r.weekStart === week) byKey.set(`${r.branchId}|${r.categoryId}`, r);
      const exits = await repo.weekExitFigures(
        tx,
        organisationId,
        watDayRange(week, addWatDays(week, 6)),
      );
      const email = lossEmail([...byKey.values()], exits, week);
      const storeName = await repo.organisationNameOf(tx, organisationId);
      let sent = 0;
      for (const admin of await this.deps.identity.headOfficeAdminsIn(tx, organisationId)) {
        const id = await this.deps.notifications.sendAlertEmail(tx, {
          to: admin.email,
          destinationMasked: maskEmail(admin.email),
          templateKey: 'weekly_loss',
          priority: 'bulk',
          params: {
            name: admin.name,
            storeName,
            week,
            weekRange: email.weekRange,
            change: email.change,
            headline: email.headline,
            preview: email.preview,
            when: 'Monday, 08:00',
            over: String(report.totals.over),
            figures: email.text,
            lines,
            link: `${this.deps.storeAppUrl.replace(/\/$/, '')}/analytics/loss?weekStart=${week}`,
            settingsLink: `${this.deps.storeAppUrl.replace(/\/$/, '')}/settings?tab=notifications`,
          },
          extras: { tiles: email.tiles, sections: email.sections },
          recipient: { type: 'user', id: admin.id },
          organisationId,
          related: { type: 'organisation', id: organisationId },
        });
        if (id !== null) sent += 1;
      }
      return sent;
    });
  }
}
