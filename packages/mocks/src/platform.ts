// Platform analytics for the super admin (13.4), as apps/api reports/service.ts platformReport
// answers: the WAT days asked for (by day only), every report's series zero-filled, additive totals
// with the rates worked out from them, and the metric definitions used.
//
// Each store's day comes from the store analytics mock's day counts, so Adunni Mart's platform
// figures are the ones its own dashboard shows: Adunni Mart is Lekki plus Ikeja, Harbour Grocers is
// Victoria Island, and Bode's Supermarket (one branch, not in the store seed) runs at six-tenths of
// Ikeja. Eko Fresh Market is still onboarding and has no sales. Skipa's fee is 2% of Harbour's
// sales, the only paid store (pilots pay none, SA-08). Loss: the pilot stores' weekly stock counts,
// dated on each counted week's Monday (loss_counts.week_start).
import {
  definitionsFor,
  reportRange,
  ReportRangeError,
  weekStartOf,
  type PlatformReport,
} from '@skipa/domain/reports';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';

import { dayCounts } from './analytics.ts';
import { BODES } from './money.ts';
import { BRANCHES, ORG } from './seed.ts';

const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';
const VI = BRANCHES[2]?.branch.branchId ?? '';

/** The series each report always has (reports/service.ts KEYS). */
const KEYS: Record<PlatformReport, readonly string[]> = {
  growth: ['devices', 'registrations'],
  engagement: ['sessions', 'visitors'],
  conversion: ['sessions', 'paid'],
  revenue: ['sales_kobo', 'skipa_fee_kobo'],
  product_health: ['succeeded', 'failed', 'posting_failures', 'exit_offline'],
  store_comparison: [],
  skipa_home: ['home_views', 'searches', 'store_switches'],
  loss: ['mismatches', 'loss_kobo'],
};

interface Store {
  organisationId: string;
  name: string;
  plan: 'pilot' | 'paid';
  day: (date: WatDate, today: WatDate) => Record<string, number>;
}

function sum(...days: Record<string, number>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of days) for (const [k, v] of Object.entries(d)) out[k] = (out[k] ?? 0) + v;
  return out;
}

function scaled(day: Record<string, number>, by: number): Record<string, number> {
  return Object.fromEntries(Object.entries(day).map(([k, v]) => [k, Math.round(v * by)]));
}

const STORES: readonly Store[] = [
  {
    organisationId: ORG.adunni,
    name: 'Adunni Mart',
    plan: 'pilot',
    day: (d, today) => sum(dayCounts(LK, d, today), dayCounts(IK, d, today)),
  },
  {
    organisationId: ORG.harbour,
    name: 'Harbour Grocers',
    plan: 'paid',
    day: (d, today) => dayCounts(VI, d, today),
  },
  {
    organisationId: BODES,
    name: 'Bode’s Supermarket',
    plan: 'pilot',
    day: (d, today) => scaled(dayCounts(IK, d, today), 0.6),
  },
];

const FEE_BPS = 200;

const daysBefore = (date: WatDate, today: WatDate) =>
  Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);

/** The platform's counts for one WAT day, every platform key, plus each store's sales. */
function platformDay(date: WatDate, today: WatDate) {
  const age = daysBefore(date, today);
  const stores = STORES.map((s) => ({ store: s, day: s.day(date, today) }));
  const all = sum(...stores.map((s) => s.day));
  const sessions = all.sessions ?? 0;
  const fee = stores
    .filter((s) => s.store.plan === 'paid')
    .reduce((n, s) => n + Math.round(((s.day.sales_kobo ?? 0) * FEE_BPS) / 10_000), 0);
  // Pilot stores count the week's loss on the Monday after; the figure is dated on the week's
  // Monday. Only weeks already over have a count.
  const counted = date === weekStartOf(date) && addWatDays(date, 7) <= today;
  const lossKobo = counted ? 1_420_000 + ((age * 37_000) % 400_000) : 0;
  return {
    values: {
      devices: Math.round((all.visitors ?? 0) * 0.14),
      registrations: Math.round((all.registered ?? 0) * 0.09),
      sessions,
      visitors: all.visitors ?? 0,
      paid: all.paid ?? 0,
      sales_kobo: all.sales_kobo ?? 0,
      skipa_fee_kobo: fee,
      succeeded: all.succeeded ?? 0,
      failed: all.failed ?? 0,
      posting_failures: age > 0 && age % 9 === 2 ? 1 : 0,
      exit_offline: age > 0 && age % 4 === 1 ? 1 : 0,
      home_views: Math.round(sessions * 0.36),
      searches: Math.round(sessions * 0.12),
      store_switches: Math.round(sessions * 0.04),
      mismatches: all.mismatches ?? 0,
      loss_kobo: lossKobo,
    } as Record<string, number>,
    byStore: stores
      .filter((s) => (s.day.sales_kobo ?? 0) > 0)
      .map((s) => ({ key: s.store.name, y: s.day.sales_kobo ?? 0 })),
  };
}

const ratio = (a: number | undefined, b: number | undefined) =>
  a === undefined || b === undefined || b === 0 ? null : Math.round((a / b) * 10_000) / 10_000;

function derived(report: PlatformReport, t: Record<string, number>): Record<string, number | null> {
  switch (report) {
    case 'product_health':
      return { success_rate: ratio(t.succeeded, (t.succeeded ?? 0) + (t.failed ?? 0)) };
    case 'conversion':
      return { conversion_rate: ratio(t.paid, t.sessions) };
    default:
      return {};
  }
}

export type PlatformFailure = { code: 'SYS-400'; field: string; message: string };

/** GET /v1/admin/analytics/{report}. `empty`: no store has traded yet (every series zero). */
export function platformReport(
  report: PlatformReport,
  query: { from?: string; to?: string },
  options: { empty?: boolean; now?: Date } = {},
): PlatformFailure | Record<string, unknown> {
  const today = watDate(options.now ?? new Date());
  let range: { from: WatDate; to: WatDate };
  try {
    range = reportRange({ ...query, granularity: 'day' }, today);
  } catch (error) {
    if (error instanceof ReportRangeError)
      return { code: 'SYS-400', field: error.field, message: error.message };
    throw error;
  }
  const values = new Map<string, number>();
  const storeKeys = new Set<string>();
  const buckets: WatDate[] = [];
  for (let d = range.from; d <= range.to; d = addWatDays(d, 1)) {
    buckets.push(d);
    if (options.empty === true || d > today) continue;
    const day = platformDay(d, today);
    if (report === 'store_comparison')
      for (const s of day.byStore) {
        storeKeys.add(s.key);
        values.set(`${s.key}|${d}`, s.y);
      }
    else for (const key of KEYS[report]) values.set(`${key}|${d}`, day.values[key] ?? 0);
  }
  const keys = [...KEYS[report], ...storeKeys];
  const series = keys.map((key) => ({
    key,
    points: buckets.map((x) => ({ x, y: values.get(`${key}|${x}`) ?? 0 })),
  }));
  const sums = Object.fromEntries(
    series.map((s) => [s.key, s.points.reduce((n, p) => n + p.y, 0)]),
  );
  const extra =
    report === 'growth'
      ? options.empty === true
        ? { stores_live: 0, branches_live: 0 }
        : { stores_live: STORES.length, branches_live: 4 }
      : {};
  const totals = { ...sums, ...extra, ...derived(report, sums) };
  return {
    report,
    from: range.from,
    to: range.to,
    branchId: null,
    series,
    totals,
    definitions: definitionsFor(Object.keys(totals)),
  };
}
