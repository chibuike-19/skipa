// Store analytics and the pilot loss programme, as apps/api reports/service.ts (13.3, SD-07, D-21,
// AN-08–10): reports bucketed in WAT by hour, day or week with every series zero-filled, additive
// totals and the rates derived from them, and the metric definitions used. Sales, receipts and
// items sold come from the reconciliation mock's days, so the two pages agree; the other counts
// are worked out from them in fixed proportions. Loss: each branch and category's weekly count
// against its baseline plus the agreed margin, for the last 8 weeks.
import {
  definitionsFor,
  isMonday,
  lossStatus,
  reportRange,
  ReportRangeError,
  weekStartOf,
  type Granularity,
  type StoreReport,
} from '@skipa/domain/reports';
import { addWatDays, parseWatDate, TimeError, watDate, type WatDate } from '@skipa/domain/time';

import { recon } from './recon.ts';
import { BRANCHES, CATALOGUE_CATEGORIES, CATALOGUE_PRODUCTS, ORG } from './seed.ts';

/** The series each report always has (reports/service.ts KEYS). */
const KEYS: Record<StoreReport, readonly string[]> = {
  traffic: ['sessions', 'visitors'],
  funnel: ['sessions', 'scanned', 'checkout', 'paid', 'exited'],
  sales: ['receipts', 'sales_kobo'],
  products: ['items_sold'],
  exit_loss: ['checks', 'flagged', 'random', 'mismatches'],
  payments: ['succeeded', 'failed'],
  shoppers: ['registered', 'guest'],
  support: ['tickets', 'resolved'],
};

/** Opening hours 08:00–21:00: the share of a day's visits in each WAT hour (canvas SD-Analytics). */
const HOUR_WEIGHTS = [
  0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 6, 9, 12, 19, 26, 21, 15, 13, 17, 19, 11, 2, 0, 0,
] as const;

const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';
const VI = BRANCHES[2]?.branch.branchId ?? '';

/** Days with no reconciliation figures (Harbour, or further back): the same pattern. */
const PATTERN: Record<string, readonly [number, number]> = {
  [LK]: [120, 15_950_00],
  [IK]: [70, 12_400_00],
  [VI]: [90, 14_200_00],
};

const daysBetween = (a: WatDate, b: WatDate) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Integers in proportion to `weights` that add up to `total` (largest remainder). */
export function split(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((n, w) => n + w, 0);
  if (sum === 0 || total === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((n, v) => n + v, 0);
  const order = exact
    .map((v, i) => [v - Math.floor(v), i] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] = (out[i] ?? 0) + 1;
    left -= 1;
  }
  return out;
}

/** One branch's counts for one WAT day, every report key. */
export function dayCounts(branchId: string, date: WatDate, today: WatDate): Record<string, number> {
  const age = daysBetween(date, today);
  if (age < 0) return {};
  const seeded = recon.days().find((d) => d.branchId === branchId && d.date === date);
  const [base, avg] = PATTERN[branchId] ?? [0, 0];
  const receipts =
    seeded?.receipts ?? Math.round((base + ((age * 7) % 30)) * (age === 0 ? 0.4 : 1));
  const salesKobo = seeded?.salesKobo ?? receipts * avg + ((age * 3_350_00) % 1_000_00);
  const itemsSold = seeded?.itemsSold ?? receipts * 6 + (age % 5);
  const sessions = Math.round(receipts / 0.71);
  const checks = receipts - (receipts >= 50 ? 1 : 0);
  const tickets = Math.round(receipts / 18);
  const registered = Math.round(receipts * 0.44);
  return {
    sessions,
    visitors: Math.round(sessions * 0.82),
    scanned: Math.round(sessions * 0.87),
    checkout: Math.round(sessions * 0.73),
    paid: receipts,
    exited: checks,
    receipts,
    sales_kobo: salesKobo,
    items_sold: itemsSold,
    checks,
    flagged: Math.round(checks * 0.158),
    random: Math.round(checks * 0.05),
    mismatches: Math.round(checks * 0.026),
    succeeded: receipts,
    failed: Math.round(receipts * 0.037),
    registered,
    guest: receipts - registered,
    tickets,
    resolved: Math.max(0, tickets - (age % 3 === 0 ? 1 : 0)),
  };
}

/** Every bucket label in the range, as the API writes them (reports/service.ts bucketsOf). */
function bucketsOf(from: WatDate, to: WatDate, granularity: Granularity): string[] {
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

const ratio = (a: number | undefined, b: number | undefined) =>
  a === undefined || b === undefined || b === 0 ? null : Math.round((a / b) * 10_000) / 10_000;

function derived(report: StoreReport, t: Record<string, number>): Record<string, number | null> {
  switch (report) {
    case 'sales':
      return {
        avg_basket_kobo: t.receipts ? Math.round((t.sales_kobo ?? 0) / t.receipts) : null,
      };
    case 'exit_loss':
      return { mismatch_rate: ratio(t.mismatches, t.checks) };
    case 'payments':
      return { success_rate: ratio(t.succeeded, (t.succeeded ?? 0) + (t.failed ?? 0)) };
    case 'funnel':
      return { conversion_rate: ratio(t.paid, t.sessions) };
    default:
      return {};
  }
}

/** Extra totals some reports have (products' top 10, payments by channel, support times). */
function extraTotals(report: StoreReport, sums: Record<string, number>): Record<string, unknown> {
  switch (report) {
    case 'products': {
      const products = CATALOGUE_PRODUCTS.filter((p) => p.status === 'available').slice(0, 10);
      const units = split(
        sums.items_sold ?? 0,
        products.map((_, i) => 15 - i),
      );
      return {
        top: products
          .map((p, i) => ({
            productId: p.id,
            name: p.name,
            quantity: units[i] ?? 0,
            salesKobo: (units[i] ?? 0) * p.priceKobo,
          }))
          .filter((p) => p.quantity > 0),
      };
    }
    case 'payments': {
      const succeeded = split(sums.succeeded ?? 0, [64, 28, 8]);
      const failed = split(sums.failed ?? 0, [40, 30, 30]);
      return {
        avg_confirm_s: (sums.succeeded ?? 0) > 0 ? 38 : null,
        byChannel: ['card', 'transfer', 'ussd'].map((channel, i) => ({
          channel,
          succeeded: succeeded[i] ?? 0,
          failed: failed[i] ?? 0,
        })),
      };
    }
    case 'traffic':
      return { sessions: sums.sessions ?? 0, visitors: sums.visitors ?? 0 };
    case 'support':
      return {
        median_first_reply_min: (sums.tickets ?? 0) > 0 ? 11 : null,
        open: (sums.tickets ?? 0) - (sums.resolved ?? 0),
      };
    default:
      return {};
  }
}

export type ReportFailure = { code: 'SYS-400'; field: string; message: string };

/** GET /v1/store/analytics/{report} for these branches. */
export function storeReport(
  report: StoreReport,
  query: { from?: string; to?: string; granularity?: string; branchId: string | null },
  branchIds: readonly string[],
  now: Date = new Date(),
): ReportFailure | Record<string, unknown> {
  const today = watDate(now);
  let range: { from: WatDate; to: WatDate; granularity: Granularity };
  try {
    range = reportRange(query, today);
  } catch (error) {
    if (error instanceof ReportRangeError)
      return { code: 'SYS-400', field: error.field, message: error.message };
    throw error;
  }
  const buckets = bucketsOf(range.from, range.to, range.granularity);
  const nowHour = (now.getUTCHours() + 1) % 24;
  const values = new Map<string, number>();
  const add = (key: string, x: string, y: number) => {
    values.set(`${key}|${x}`, (values.get(`${key}|${x}`) ?? 0) + y);
  };
  for (let d = range.from; d <= range.to; d = addWatDays(d, 1)) {
    for (const branchId of branchIds) {
      const counts = dayCounts(branchId, d, today);
      for (const key of KEYS[report]) {
        const total = counts[key] ?? 0;
        if (range.granularity === 'day') add(key, d, total);
        else if (range.granularity === 'week') add(key, weekStartOf(d), total);
        else {
          // Today only up to the current hour.
          const weights = HOUR_WEIGHTS.map((w, h) => (d === today && h > nowHour ? 0 : w));
          split(total, weights).forEach((y, h) => {
            add(key, `${d}T${String(h).padStart(2, '0')}:00`, y);
          });
        }
      }
    }
  }
  const series = KEYS[report].map((key) => ({
    key,
    points: buckets.map((x) => ({ x, y: values.get(`${key}|${x}`) ?? 0 })),
  }));
  const sums = Object.fromEntries(
    series.map((s) => [s.key, s.points.reduce((n, p) => n + p.y, 0)]),
  );
  const totals = { ...sums, ...extraTotals(report, sums), ...derived(report, sums) };
  return {
    report,
    from: range.from,
    to: range.to,
    branchId: query.branchId,
    series,
    totals,
    definitions: definitionsFor(Object.keys(totals)),
  };
}

// ---- loss (pilot stores: SD-07, D-21) ------------------------------------------------------------

const LOSS_WEEKS = 8;
const CATEGORY = Object.fromEntries(CATALOGUE_CATEGORIES.map((c) => [c.name, c.id])) as Record<
  string,
  string
>;
const categoryName = (id: string) => CATALOGUE_CATEGORIES.find((c) => c.id === id)?.name ?? '';
const branchName = (id: string) =>
  BRANCHES.find((b) => b.branch.branchId === id)?.branch.branchName ?? '';

interface LossSeed {
  branchId: string;
  category: string;
  /** Skipa sales of the category in a week, in kobo. */
  weeklySalesKobo: number;
  /** Loss rate before Skipa, in basis points; null: no baseline recorded. */
  baselineBps: number | null;
  marginBps: number;
  /** Rate each week, oldest first, the last full week last; null: not counted. */
  ratesBps: readonly (number | null)[];
}

// Alcoholic drinks at Lekki is over its allowance last week (its agreed margin is small); Snacks has
// counts but no baseline; Ikeja hasn't counted Alcoholic drinks for last week yet.
const LOSS_SEEDS: readonly LossSeed[] = [
  {
    branchId: LK,
    category: 'Drinks',
    weeklySalesKobo: 1_610_000_00,
    baselineBps: 50,
    marginBps: 300,
    ratesBps: [62, 58, 55, 51, 50, 49, 52, 48],
  },
  {
    branchId: LK,
    category: 'Alcoholic drinks',
    weeklySalesKobo: 540_000_00,
    baselineBps: 90,
    marginBps: 25,
    ratesBps: [104, 98, 95, 90, 101, 99, 108, 120],
  },
  {
    branchId: LK,
    category: 'Packaged food',
    weeklySalesKobo: 2_840_000_00,
    baselineBps: 60,
    marginBps: 300,
    ratesBps: [70, 66, 61, 58, 55, 53, 51, 50],
  },
  {
    branchId: LK,
    category: 'Household',
    weeklySalesKobo: 1_220_000_00,
    baselineBps: 110,
    marginBps: 300,
    ratesBps: [95, 80, 66, 58, 49, 45, 41, 40],
  },
  {
    branchId: LK,
    category: 'Snacks',
    weeklySalesKobo: 380_000_00,
    baselineBps: null,
    marginBps: 300,
    ratesBps: [null, null, null, null, 75, 72, 71, 70],
  },
  {
    branchId: IK,
    category: 'Drinks',
    weeklySalesKobo: 930_000_00,
    baselineBps: 55,
    marginBps: 300,
    ratesBps: [60, 57, 52, 50, 49, 47, 46, 45],
  },
  {
    branchId: IK,
    category: 'Alcoholic drinks',
    weeklySalesKobo: 310_000_00,
    baselineBps: 95,
    marginBps: 300,
    ratesBps: [110, 104, 99, 97, 94, 92, 90, null],
  },
];

interface LossCount {
  lossKobo: number;
  skipaSalesKobo: number;
}

const lossState = {
  /** `${branchId}|${categoryId}|${weekStart}` */
  counts: new Map<string, LossCount>(),
  baselines: new Map<
    string,
    { lossKobo: number; salesKobo: number; agreedMarginBps: number } | null
  >(),
  sales: new Map<string, number>(),
};

const lastFullWeek = (now: Date) => addWatDays(weekStartOf(watDate(now)), -7);

export function resetLoss(now: Date = new Date()): void {
  lossState.counts.clear();
  lossState.baselines.clear();
  lossState.sales.clear();
  const last = lastFullWeek(now);
  for (const s of LOSS_SEEDS) {
    const categoryId = CATEGORY[s.category] ?? '';
    const pair = `${s.branchId}|${categoryId}`;
    lossState.sales.set(pair, s.weeklySalesKobo);
    // Thirteen weeks before go-live.
    const baselineSales = s.weeklySalesKobo * 13;
    lossState.baselines.set(
      pair,
      s.baselineBps === null
        ? null
        : {
            salesKobo: baselineSales,
            lossKobo: Math.round((baselineSales * s.baselineBps) / 10_000),
            agreedMarginBps: s.marginBps,
          },
    );
    s.ratesBps.forEach((rate, i) => {
      if (rate === null) return;
      const week = addWatDays(last, -7 * (s.ratesBps.length - 1 - i));
      const sales = s.weeklySalesKobo + i * 10_000_00;
      lossState.counts.set(`${pair}|${week}`, {
        skipaSalesKobo: sales,
        lossKobo: Math.round((sales * rate) / 10_000),
      });
    });
  }
}
resetLoss();

export type LossFailure =
  { code: 'SYS-400'; field: string; message: string } | { code: 'SYS-409'; message: string };

/** A report body has no `code`; a refusal does. */
export const isFailure = <F extends { code: string }>(r: F | Record<string, unknown>): r is F =>
  typeof r.code === 'string';

const asDate = (field: string, value: string): WatDate | LossFailure => {
  try {
    return parseWatDate(value);
  } catch (error) {
    if (error instanceof TimeError)
      return { code: 'SYS-400', field, message: `${field} must be a date` };
    throw error;
  }
};

/** GET /v1/store/loss-report: the organisation's pilot categories at these branches. */
export function lossReport(
  organisationId: string,
  branchIds: readonly string[],
  weekStart: string | null,
  baselinesRecorded: readonly {
    branchId: string;
    categoryId: string;
    salesKobo: number;
    lossKobo: number;
    agreedMarginBps: number;
  }[],
  now: Date = new Date(),
): LossFailure | Record<string, unknown> {
  const parsed =
    weekStart === null || weekStart === '' ? lastFullWeek(now) : asDate('weekStart', weekStart);
  if (typeof parsed !== 'string') return parsed;
  const week = parsed;
  if (!isMonday(week))
    return { code: 'SYS-400', field: 'weekStart', message: 'weekStart is a Monday' };
  const first = addWatDays(week, -7 * (LOSS_WEEKS - 1));
  const weeks = bucketsOf(first, week, 'week');
  const pairs = new Set<string>();
  if (organisationId === ORG.adunni) for (const k of lossState.baselines.keys()) pairs.add(k);
  for (const b of baselinesRecorded) pairs.add(`${b.branchId}|${b.categoryId}`);
  const series = [];
  const categories = [];
  for (const pair of [...pairs].sort()) {
    const [branchId = '', categoryId = ''] = pair.split('|');
    if (!branchIds.includes(branchId)) continue;
    // A baseline recorded in the dashboard (catalogue) replaces the seeded one.
    const recorded = baselinesRecorded
      .filter((b) => b.branchId === branchId && b.categoryId === categoryId)
      .at(-1);
    const baseline =
      recorded === undefined
        ? (lossState.baselines.get(pair) ?? null)
        : {
            salesKobo: recorded.salesKobo,
            lossKobo: recorded.lossKobo,
            agreedMarginBps: recorded.agreedMarginBps,
          };
    const label = `${branchName(branchId)} · ${categoryName(categoryId)}`;
    series.push({
      key: label,
      points: weeks.map((x) => {
        const c = lossState.counts.get(`${pair}|${x}`);
        const s = c === undefined ? null : lossStatus({ count: c, baseline });
        return { x, y: s?.rateBps ?? 0 };
      }),
    });
    const current = lossState.counts.get(`${pair}|${week}`);
    const status = lossStatus({ count: current ?? null, baseline });
    categories.push({
      branchId,
      branchName: branchName(branchId),
      categoryId,
      categoryName: categoryName(categoryId),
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

/** POST /v1/store/loss-counts: one count per branch, category and week. */
export function recordLossCount(
  input: { branchId: string; categoryId: string; weekStart: string; lossKobo: number },
  now: Date = new Date(),
): LossFailure | null {
  const week = asDate('weekStart', input.weekStart);
  if (typeof week !== 'string') return week;
  if (!isMonday(week))
    return { code: 'SYS-400', field: 'weekStart', message: 'weekStart is a Monday' };
  if (week > weekStartOf(watDate(now)))
    return { code: 'SYS-400', field: 'weekStart', message: 'that week has not started' };
  if (!Number.isInteger(input.lossKobo) || input.lossKobo < 0)
    return { code: 'SYS-400', field: 'lossKobo', message: 'lossKobo is a whole number of kobo' };
  const pair = `${input.branchId}|${input.categoryId}`;
  const key = `${pair}|${week}`;
  if (lossState.counts.has(key))
    return { code: 'SYS-409', message: 'this week is already counted for that category' };
  lossState.counts.set(key, {
    lossKobo: input.lossKobo,
    // The API takes these from the week's receipts.
    skipaSalesKobo: lossState.sales.get(pair) ?? 0,
  });
  return null;
}
