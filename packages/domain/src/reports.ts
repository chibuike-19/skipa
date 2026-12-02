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
