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
//
// Gaps 91–95 (backend batch 5): each report's extra totals, as reports/breakdowns.ts adds them —
// active, cross-store and registered shoppers with weekly cohorts; conversion by network and
// browser; sales by channel, the cost Skipa bore and pilot sales; p75 timings, errors per 100
// sessions and POS sync success; each store side by side; and the pilot stores' loss categories,
// checker alerts and exit checks by store.
import {
  definitionsFor,
  reportRange,
  ReportRangeError,
  weekStartOf,
  type PlatformReport,
} from '@skipa/domain/reports';
import { lossStatus } from '@skipa/domain/reports';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';

import { dayCounts } from './analytics.ts';
import { BODES } from './money.ts';
import { BRANCHES, CATALOGUE_CATEGORIES, ORG, TOBI } from './seed.ts';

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
  /** Shoppers' average rating and the mismatch rate at its exits (the canvas's figures). */
  rating: number;
  mismatchRate: number;
  /** Check-in to paid at this store (the canvas's figures; the day counts share one rate). */
  conversion: number;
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
    rating: 4.6,
    mismatchRate: 0.026,
    conversion: 0.71,
  },
  {
    organisationId: ORG.harbour,
    name: 'Harbour Grocers',
    plan: 'paid',
    day: (d, today) => dayCounts(VI, d, today),
    rating: 4.7,
    mismatchRate: 0.018,
    conversion: 0.74,
  },
  {
    organisationId: BODES,
    name: 'Bode’s Supermarket',
    plan: 'pilot',
    day: (d, today) => scaled(dayCounts(IK, d, today), 0.6),
    rating: 4.2,
    mismatchRate: 0.031,
    conversion: 0.61,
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

const part = (n: number, by: number) => Math.round(n * by);

/** Each store's sums over the days asked for (sales, sessions, paid). */
function storeSums(days: readonly WatDate[], today: WatDate) {
  return STORES.map((s) => ({
    store: s,
    sums: sum(...days.filter((d) => d <= today).map((d) => s.day(d, today))),
  }));
}

/** Weekly cohorts by the week of a shopper's first paid visit: shoppers, then those back 1..n weeks on. */
function cohorts(from: WatDate, to: WatDate) {
  const kept = [0.44, 0.33, 0.26, 0.22, 0.19, 0.17, 0.16, 0.15, 0.14, 0.13, 0.12, 0.12, 0.11];
  const out: { week: WatDate; shoppers: number; retained: number[] }[] = [];
  let i = 0;
  for (let w = weekStartOf(from); w <= to; w = addWatDays(w, 7)) {
    const shoppers = 212 + i * 41;
    // Week n later counts once it has ended.
    let later = 0;
    while (addWatDays(w, 7 * (later + 1) + 6) <= to && later < kept.length) later += 1;
    out.push({
      week: w,
      shoppers,
      retained: Array.from({ length: later }, (_, n) =>
        part(shoppers, (kept[n] ?? 0.1) + i * 0.01),
      ),
    });
    i += 1;
  }
  return out;
}

const NAMES = CATALOGUE_CATEGORIES.map((c) => ({ id: c.id, name: c.name }));
const BODES_BRANCH = '0193a1f2-0000-7000-8000-0000000000bb';

/** The pilot stores' categories for a counted week: loss and Skipa sales, against baseline. */
function lossCategories() {
  const cat = (i: number) => NAMES[i] ?? { id: `cat-${String(i)}`, name: 'Other' };
  const rows: [string, string, string, number, number, number, number][] = [
    // store, branchId, branch, category index, loss %, baseline %, sales ₦
    ['Bode’s Supermarket', BODES_BRANCH, 'Wuse 2', 1, 1.6, 0.8, 1_400_000],
    ['Adunni Mart', LK, 'Lekki Phase 1', 1, 1.2, 0.9, 3_100_000],
    ['Adunni Mart', LK, 'Lekki Phase 1', 3, 0.4, 1.1, 2_200_000],
    ['Adunni Mart', IK, 'Ikeja GRA', 2, 0.5, 0.6, 2_600_000],
    ['Bode’s Supermarket', BODES_BRANCH, 'Wuse 2', 2, 0.6, 0.7, 900_000],
  ];
  return rows.map(([storeName, branchId, branchName, c, lossPct, basePct, salesNaira]) => {
    const skipaSalesKobo = salesNaira * 100;
    const lossKobo = Math.round((skipaSalesKobo * lossPct) / 100);
    const status = lossStatus({
      count: { lossKobo, skipaSalesKobo },
      baseline: {
        lossKobo: Math.round(skipaSalesKobo * basePct) / 100,
        salesKobo: skipaSalesKobo,
        agreedMarginBps: 20,
      },
    });
    return {
      storeName,
      branchId,
      branchName,
      categoryId: cat(c).id,
      categoryName: cat(c).name,
      lossKobo,
      skipaSalesKobo,
      lossRateBps: status.rateBps,
      allowedBps: status.allowedBps,
      status: status.status,
    };
  });
}

/** Each report's extra totals (gaps 91–95); empty lists and nulls before any store has traded. */
function extras(
  report: PlatformReport,
  sums: Record<string, number>,
  range: { from: WatDate; to: WatDate },
  days: readonly WatDate[],
  today: WatDate,
  empty: boolean,
): Record<string, unknown> {
  const share = days.length / 30;
  switch (report) {
    case 'growth': {
      // The growth report has no visitors series: active shoppers are the stores' visitors.
      const visitors = storeSums(days, today).reduce((n, s) => n + (s.sums.visitors ?? 0), 0);
      const active = empty ? 0 : part(visitors, 0.58);
      return {
        active_shoppers: active,
        cross_store_shoppers: part(active, 0.09),
        registered_shoppers: part(active, 0.41),
        week2_retention: empty ? null : 0.44,
        cohorts: empty ? [] : cohorts(range.from, range.to),
      };
    }
    case 'conversion': {
      const by = (rows: [string | null, number, number][], key: 'network' | 'browser') =>
        empty
          ? []
          : rows.map(([name, ofSessions, rate]) => {
              const sessions = part(sums.sessions ?? 0, ofSessions);
              const paid = part(sessions, rate);
              return {
                [key]: name,
                sessions,
                paid,
                conversionRate:
                  sessions === 0 ? null : Math.round((paid / sessions) * 10_000) / 10_000,
              };
            });
      return {
        byNetwork: by(
          [
            ['4g', 0.58, 0.74],
            ['3g', 0.24, 0.63],
            [null, 0.12, 0.77],
            ['2g', 0.06, 0.52],
          ],
          'network',
        ),
        byBrowser: by(
          [
            ['Chrome Android', 0.61, 0.71],
            ['Safari iOS', 0.22, 0.72],
            ['Samsung Internet', 0.11, 0.66],
            ['Opera Mini', 0.06, 0.52],
          ],
          'browser',
        ),
      };
    }
    case 'revenue': {
      const stores = storeSums(days, today);
      const sales = sums.sales_kobo ?? 0;
      const paid = stores.reduce((n, s) => n + (s.sums.paid ?? 0), 0);
      const pilots = stores
        .filter((s) => s.store.plan === 'pilot')
        .reduce((n, s) => n + (s.sums.sales_kobo ?? 0), 0);
      // Whole naira per channel, the last taking the rest so the channels add up to sales.
      const card = part(sales / 100, 0.64) * 100;
      const transfer = part(sales / 100, 0.28) * 100;
      const cardReceipts = part(paid, 0.62);
      const transferReceipts = part(paid, 0.27);
      return {
        skipa_cost_kobo: empty ? 0 : part(2_945_000, share),
        pilot_sales_kobo: pilots,
        byChannel: empty
          ? []
          : [
              { channel: 'card', receipts: cardReceipts, salesKobo: card },
              { channel: 'transfer', receipts: transferReceipts, salesKobo: transfer },
              {
                channel: 'ussd',
                receipts: paid - cardReceipts - transferReceipts,
                salesKobo: sales - card - transfer,
              },
            ],
      };
    }
    case 'product_health':
      return empty
        ? {
            page_load_p75_ms: null,
            scan_p75_ms: null,
            payment_confirm_p75_ms: null,
            errors_per_100_sessions: null,
            pos_sync_success_rate: null,
          }
        : {
            page_load_p75_ms: 1_900,
            scan_p75_ms: 400,
            payment_confirm_p75_ms: 6_200,
            errors_per_100_sessions: 1.2,
            pos_sync_success_rate: 0.981,
          };
    case 'store_comparison':
      return {
        stores: storeSums(days, today)
          .filter((s) => !empty && (s.sums.sales_kobo ?? 0) > 0)
          .map(({ store, sums: x }) => ({
            organisationId: store.organisationId,
            name: store.name,
            salesKobo: x.sales_kobo ?? 0,
            sessions: x.sessions ?? 0,
            // Skipa has no till transaction counts to measure adoption against.
            adoptionPct: null,
            conversionRate: (x.sessions ?? 0) === 0 ? null : store.conversion,
            averageRating: store.rating,
            mismatchRate: store.mismatchRate,
          }))
          .sort((a, b) => b.salesKobo - a.salesKobo),
      };
    case 'loss': {
      const sunday = addWatDays(weekStartOf(range.to), 6) === range.to;
      const week = sunday ? weekStartOf(range.to) : addWatDays(weekStartOf(range.to), -7);
      const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
      return {
        lossWeekStart: week,
        categories: empty ? [] : lossCategories(),
        checkerAlerts: empty
          ? []
          : [
              {
                checkerId: TOBI.id,
                checkerName: TOBI.name,
                organisationId: ORG.adunni,
                storeName: 'Adunni Mart',
                branchName: 'Lekki Phase 1',
                signal: 'low_mismatch_rate',
                raisedAt: ago(20),
              },
              {
                checkerId: '0193a1f2-0000-7000-8000-00000000c006',
                checkerName: 'Ngozi E.',
                organisationId: ORG.adunni,
                storeName: 'Adunni Mart',
                branchName: 'Ikeja GRA',
                signal: 'large_basket_not_weighed',
                raisedAt: ago(44),
              },
            ],
        byStore: empty
          ? []
          : [
              [ORG.adunni, 'Adunni Mart', 1_163, 0.159, 0.076, 0.026, 170],
              [ORG.harbour, 'Harbour Grocers', 702, 0.141, 0.05, 0.018, 130],
              [BODES, 'Bode’s Supermarket', 388, 0.182, 0.1, 0.031, 185],
            ].map(([organisationId, name, checks, flagged, randomRate, mismatchRate, secs]) => ({
              organisationId,
              name,
              checks: part(checks as number, share),
              flagged: part(part(checks as number, share), flagged as number),
              randomRate,
              mismatchRate,
              medianSecondsToExit: secs,
            })),
      };
    }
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
  const totals = {
    ...sums,
    ...extra,
    ...derived(report, sums),
    ...extras(report, sums, range, buckets, today, options.empty === true),
  };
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
