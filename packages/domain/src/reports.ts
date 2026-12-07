// Reports (PRD 13.3, 13.4, SD-07, D-21, AN-08, AN-09). Pure: no I/O. Reports are SQL over our own
// tables, bucketed in WAT; each returns the metric-dictionary definitions it used.
import { addWatDays, parseWatDate, TimeError, type WatDate } from './time.ts';

export type Granularity = 'hour' | 'day' | 'week';

export const STORE_REPORTS = [
  'traffic',
  'funnel',
  'sales',
  'products',
  'exit_loss',
  'payments',
  'shoppers',
  'support',
] as const;
export type StoreReport = (typeof STORE_REPORTS)[number];

export const PLATFORM_REPORTS = [
  'growth',
  'engagement',
  'conversion',
  'revenue',
  'product_health',
  'store_comparison',
  'skipa_home',
  'loss',
] as const;
export type PlatformReport = (typeof PLATFORM_REPORTS)[number];

/** Longest range per granularity, so a report stays a few hundred points. */
export const MAX_DAYS: Record<Granularity, number> = { hour: 7, day: 92, week: 366 };
const DEFAULT_DAYS = 7;

export class ReportRangeError extends Error {
  override name = 'ReportRangeError';
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.field = field;
  }
}

/** The report's WAT date range and granularity, with defaults: the last 7 days by day. */
export function reportRange(
  input: { from?: string | undefined; to?: string | undefined; granularity?: string | undefined },
  today: WatDate,
): { from: WatDate; to: WatDate; granularity: Granularity } {
  const granularity = input.granularity ?? 'day';
  if (granularity !== 'hour' && granularity !== 'day' && granularity !== 'week')
    throw new ReportRangeError('granularity', 'granularity is hour, day or week');
  const parse = (field: string, value: string | undefined, fallback: WatDate) => {
    if (value === undefined || value === '') return fallback;
    try {
      return parseWatDate(value);
    } catch (error) {
      if (error instanceof TimeError)
        throw new ReportRangeError(field, `${field} must be a date like 2026-12-01`);
      throw error;
    }
  };
  const to = parse('to', input.to, today);
  const from = parse('from', input.from, addWatDays(to, 1 - DEFAULT_DAYS));
  if (to < from) throw new ReportRangeError('from', 'from is after to');
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_DAYS[granularity])
    throw new ReportRangeError(
      'to',
      `at most ${String(MAX_DAYS[granularity])} days by ${granularity}`,
    );
  return { from, to, granularity };
}

/** The Monday of a WAT date's week (loss counts and weekly buckets start on Monday). */
export function weekStartOf(date: WatDate): WatDate {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addWatDays(date, -((day + 6) % 7));
}

export function isMonday(date: WatDate): boolean {
  return new Date(`${date}T12:00:00Z`).getUTCDay() === 1;
}

/** Metric dictionary (AN-08): returned with each report and shown as tile tooltips. */
export const DEFINITIONS: Readonly<Record<string, string>> = {
  sessions: 'Check-ins: one per shopping session started (AN-09: visits are sessions).',
  visitors: 'Distinct devices that checked in (AN-09: never mixed with shoppers).',
  scanned: 'Sessions with at least one product scanned.',
  checkout: 'Sessions where the shopper tapped Pay.',
  paid: 'Orders confirmed Paid by Paystack.',
  exited: 'Paid orders that walked out through an exit check.',
  receipts: 'Orders confirmed Paid, by the time they were paid (WAT).',
  sales_kobo: 'Total of Paid orders, in kobo, refunds not deducted.',
  avg_basket_kobo: 'Sales divided by receipts.',
  items_sold: 'Units on Paid orders.',
  checks: 'Exit checks completed.',
  flagged: 'Exit checks that needed the items checked (flag rules or random).',
  mismatches: 'Exit checks recorded as a mismatch.',
  mismatch_rate: 'Mismatches divided by completed exit checks.',
  succeeded: 'Payment attempts Paystack confirmed.',
  failed: 'Payment attempts that failed or were abandoned.',
  success_rate: 'Confirmed attempts divided by confirmed and failed ones.',
  avg_confirm_s: 'Average seconds from starting payment to Paystack confirming it.',
  registered: 'Paid orders by registered shoppers.',
  guest: 'Paid orders by guests.',
  tickets: 'Support tickets opened.',
  resolved: 'Support tickets resolved.',
  median_first_reply_min: 'Median minutes from a ticket opening to the store’s first reply.',
  devices: 'New devices that opened Skipa for the first time.',
  registrations: 'Shoppers who finished registering.',
  skipa_fee_kobo: 'Skipa’s fee on Paid orders (not reversed by refunds, AD-08).',
  posting_failures: 'POS postings Skipa gave up on (POS-010/012).',
  exit_offline: 'Times an exit phone went offline.',
  home_views: 'Skipa home tab opens.',
  searches: 'Store searches.',
  store_switches: 'Times a shopper switched store.',
  loss_kobo: 'Stock-count loss the store entered for the week, in kobo.',
  loss_rate_bps: 'Loss divided by Skipa sales of the category that week, in basis points.',
  allowed_bps: 'The baseline loss rate plus the agreed margin (default 3%, PRD 2.4).',
  new_visitors: 'Devices checking in at this store for the first time.',
  returning_visitors: 'Devices that had checked in at this store before the period.',
  not_found_scans: 'Scans of barcodes the store’s catalogue doesn’t have.',
  not_included_scans:
    'Scans of products the store doesn’t sell on Skipa (till only, paused, by weight).',
  refunds: 'Refunds the store paid in the period.',
  refunds_kobo: 'Total of refunds paid in the period, in kobo.',
  chargebacks: 'Chargebacks opened in the period.',
  chargebacks_kobo: 'Total of chargebacks opened in the period, in kobo.',
  chargebacks_lost: 'Chargebacks lost or accepted in the period.',
  ratings: 'Receipts rated in the period.',
  average_rating: 'Average receipt rating, 1 to 5.',
  active_shoppers: 'Registered shoppers with a Paid order in the period.',
  cross_store_shoppers: 'Registered shoppers who paid at more than one store in the period.',
  registered_shoppers: 'Shoppers with a Skipa account today.',
  week2_retention:
    'Of shoppers whose first paid visit was in a week, the share who paid again the next week.',
  skipa_cost_kobo: 'Refunds and lost chargebacks Skipa bore (AD 8.4), in kobo.',
  pilot_sales_kobo: 'Sales at pilot stores, in kobo.',
  page_load_p75_ms: '75th percentile of the shopper app’s load time, in milliseconds.',
  scan_p75_ms: '75th percentile of the time from scanning a barcode to the product showing.',
  payment_confirm_p75_ms:
    '75th percentile of the time from starting payment to Paystack confirming it.',
  errors_per_100_sessions: 'Shopper app errors per 100 check-ins.',
  pos_sync_success_rate: 'POS postings that went through, of those that finished.',
};

export function definitionsFor(keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.flatMap((k) => (DEFINITIONS[k] ? [[k, DEFINITIONS[k]]] : [])));
}

// ---- loss (SD-07, D-21, PRD 2.4) -------------------------------------------------------------------

export type LossStatus = 'within' | 'over' | 'no_baseline' | 'no_count' | 'no_sales';

/** Basis points of loss to sales, rounded half up; null without sales. */
export function lossRateBps(lossKobo: number, salesKobo: number): number | null {
  if (salesKobo <= 0) return null;
  return Math.floor((lossKobo * 10_000 + Math.floor(salesKobo / 2)) / salesKobo);
}

/** A category's week against its baseline: within when loss stays at or under baseline + margin. */
export function lossStatus(input: {
  count: { lossKobo: number; skipaSalesKobo: number } | null;
  baseline: { lossKobo: number; salesKobo: number; agreedMarginBps: number } | null;
}): { status: LossStatus; rateBps: number | null; allowedBps: number | null } {
  const allowed =
    input.baseline === null
      ? null
      : (lossRateBps(input.baseline.lossKobo, input.baseline.salesKobo) ?? 0) +
        input.baseline.agreedMarginBps;
  if (input.count === null) return { status: 'no_count', rateBps: null, allowedBps: allowed };
  const rate = lossRateBps(input.count.lossKobo, input.count.skipaSalesKobo);
  if (rate === null) return { status: 'no_sales', rateBps: null, allowedBps: allowed };
  if (allowed === null) return { status: 'no_baseline', rateBps: rate, allowedBps: null };
  return { status: rate <= allowed ? 'within' : 'over', rateBps: rate, allowedBps: allowed };
}

// ---- "What stands out" (gap 60, lead 7 Dec 2026: simple fixed rules) --------------------------------

interface Headline {
  /** How the note names it. */
  readonly label: string;
  /** Whether a rise is good news. */
  readonly higherIsBetter: boolean;
  /** A rate (0–1): the note shows both values instead of a relative change. */
  readonly rate?: boolean;
}

/** The figures each report's notes compare with the previous period. */
export const HEADLINES: Readonly<
  Record<StoreReport | PlatformReport, Readonly<Record<string, Headline>>>
> = {
  traffic: {
    sessions: { label: 'Check-ins', higherIsBetter: true },
    visitors: { label: 'Visitors', higherIsBetter: true },
  },
  funnel: { conversion_rate: { label: 'Conversion', higherIsBetter: true, rate: true } },
  sales: {
    sales_kobo: { label: 'Sales', higherIsBetter: true },
    avg_basket_kobo: { label: 'Average basket', higherIsBetter: true },
  },
  products: { items_sold: { label: 'Items sold', higherIsBetter: true } },
  exit_loss: {
    mismatch_rate: { label: 'Exit mismatch rate', higherIsBetter: false, rate: true },
  },
  payments: { success_rate: { label: 'Payment success', higherIsBetter: true, rate: true } },
  shoppers: { registered: { label: 'Visits by registered shoppers', higherIsBetter: true } },
  support: { tickets: { label: 'Support tickets', higherIsBetter: false } },
  growth: {
    devices: { label: 'New devices', higherIsBetter: true },
    registrations: { label: 'Registrations', higherIsBetter: true },
  },
  engagement: { sessions: { label: 'Check-ins', higherIsBetter: true } },
  conversion: { conversion_rate: { label: 'Conversion', higherIsBetter: true, rate: true } },
  revenue: {
    sales_kobo: { label: 'Sales', higherIsBetter: true },
    skipa_fee_kobo: { label: 'Skipa fees', higherIsBetter: true },
  },
  product_health: {
    success_rate: { label: 'Payment success', higherIsBetter: true, rate: true },
    posting_failures: { label: 'POS posting failures', higherIsBetter: false },
  },
  store_comparison: {},
  skipa_home: { home_views: { label: 'Skipa home views', higherIsBetter: true } },
  loss: { mismatches: { label: 'Exit mismatches', higherIsBetter: false } },
};

/** A note is written when a figure moves this much (relative) on the previous period. */
export const INSIGHT_MIN_CHANGE = 0.1;
/** Counts smaller than this in the previous period are too small to compare. */
export const INSIGHT_MIN_BASE = 5;
/** At most this many notes, largest change first. */
export const INSIGHT_LIMIT = 3;

export interface Insight {
  metric: string;
  /** Relative change on the previous period, e.g. 0.18 for +18%. */
  change: number;
  tone: 'good' | 'bad';
  text: string;
}

function pct(rate: number): string {
  return `${String(Math.round(rate * 1000) / 10)}%`;
}

/**
 * Plain notes for the report's headline figures that moved by 10% or more against the previous
 * period of the same length (`days` long).
 */
export function insightsFor(
  report: StoreReport | PlatformReport,
  current: Readonly<Record<string, unknown>>,
  previous: Readonly<Record<string, unknown>>,
  days: number,
): Insight[] {
  const period = days === 1 ? 'the day before' : `the previous ${String(days)} days`;
  const notes: Insight[] = [];
  for (const [metric, h] of Object.entries(HEADLINES[report])) {
    const now = current[metric];
    const before = previous[metric];
    if (typeof now !== 'number' || typeof before !== 'number' || before <= 0) continue;
    if (!h.rate && before < INSIGHT_MIN_BASE) continue;
    const change = (now - before) / before;
    if (Math.abs(change) < INSIGHT_MIN_CHANGE) continue;
    const up = change > 0;
    const text = h.rate
      ? `${h.label} ${up ? 'rose' : 'fell'} to ${pct(now)}, from ${pct(before)} ${period}.`
      : `${h.label} ${up ? 'up' : 'down'} ${String(Math.round(Math.abs(change) * 100))}% on ${period}.`;
    notes.push({
      metric,
      change: Math.round(change * 10_000) / 10_000,
      tone: up === h.higherIsBetter ? 'good' : 'bad',
      text,
    });
  }
  return notes.sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, INSIGHT_LIMIT);
}
