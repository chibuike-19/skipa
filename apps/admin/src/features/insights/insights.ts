// Platform analytics and loss for the super admin (Admin-A08: 13.4, 11.1, AN-08–10): the period a
// report covers, its query, the period before for comparisons, and reading a report's series and
// totals. Every figure is the API's; the page only compares two of them, divides one total by
// another, or adds days up into weeks.
import { unwrap } from '@skipa/api-client';
import type { PlatformReport } from '@skipa/domain/reports';
import { weekStartOf } from '@skipa/domain/reports';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

/** Analytics tabs in the canvas's order, and the API report each reads (Retention reads the growth
 * report's cohorts). */
export const TABS = {
  growth: 'growth',
  retention: 'growth',
  conversion: 'conversion',
  revenue: 'revenue',
  health: 'product_health',
  compare: 'store_comparison',
  home: 'skipa_home',
} as const satisfies Record<string, PlatformReport>;
export type Tab = keyof typeof TABS;
export const TAB_LIST = Object.keys(TABS) as Tab[];
export const isTab = (v: string): v is Tab => v in TABS;

export const PERIODS = ['7d', '30d', '90d'] as const;
export type Period = (typeof PERIODS)[number];
export const DEFAULT_PERIOD: Period = '30d';
const DAYS: Record<Period, number> = { '7d': 7, '30d': 30, '90d': 90 };

export const isPeriod = (v: unknown): v is Period => PERIODS.includes(v as Period);

export interface Range {
  from: WatDate;
  to: WatDate;
}

/** The WAT days a period covers, ending today (the API buckets platform reports by day). */
export function periodRange(period: Period, now: Date): Range {
  const to = watDate(now);
  return { from: addWatDays(to, 1 - DAYS[period]), to };
}

/** The same number of days just before. */
export function previousRange(period: Period, range: Range): Range {
  return { from: addWatDays(range.from, -DAYS[period]), to: addWatDays(range.from, -1) };
}

export interface ReportPoint {
  x: string;
  y: number;
}
export interface Report {
  report: string;
  from: string;
  to: string;
  branchId?: string | null;
  series: { key: string; points: ReportPoint[] }[];
  totals: Record<string, unknown>;
  definitions?: Record<string, unknown>;
}

export const platformQuery = (report: PlatformReport, range: Range) =>
  queryOptions({
    queryKey: ['admin', 'analytics', report, range.from, range.to] as const,
    queryFn: (): Promise<Report> =>
      unwrap<Report>(
        api.GET('/v1/admin/analytics/{report}', {
          params: { path: { report }, query: { from: range.from, to: range.to } },
        }),
      ),
    staleTime: 60_000,
  });

/** A number in a report's totals; null when absent or not a number (a rate with nothing to divide). */
export function total(report: Report | undefined, key: string): number | null {
  const v = report?.totals[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function series(report: Report | undefined, key: string): ReportPoint[] {
  return report?.series.find((s) => s.key === key)?.points ?? [];
}

/** A list in a report's totals (the gap 91–95 breakdowns); empty when absent. */
export function list<T>(report: Report | undefined, key: string): T[] {
  const v = report?.totals[key];
  return Array.isArray(v) ? (v as T[]) : [];
}

export interface Cohort {
  week: string;
  shoppers: number;
  /** Shoppers back 1, 2, … weeks after their first week, for the weeks already over. */
  retained: number[];
}
export interface ConversionSplit {
  network?: string | null;
  browser?: string | null;
  sessions: number;
  paid: number;
  conversionRate: number | null;
}
export interface Channel {
  channel: string;
  receipts: number;
  salesKobo: number;
}
export interface StoreRow {
  organisationId: string;
  name: string;
  salesKobo: number;
  sessions: number;
  adoptionPct: number | null;
  conversionRate: number | null;
  averageRating: number | null;
  mismatchRate: number | null;
}
export interface LossCategory {
  storeName: string | null;
  branchId: string;
  branchName: string;
  categoryId: string;
  categoryName: string;
  lossKobo: number | null;
  lossRateBps: number | null;
  allowedBps: number | null;
  status: 'within' | 'over' | 'no_baseline' | 'no_count' | 'no_sales';
}
export interface CheckerAlert {
  checkerId: string;
  checkerName: string;
  storeName: string;
  branchName: string;
  signal: string;
  raisedAt: string;
}
export interface ExitByStore {
  organisationId: string;
  name: string;
  checks: number;
  flagged: number;
  randomRate: number | null;
  mismatchRate: number | null;
  medianSecondsToExit: number | null;
}

/** The API's metric definition (AN-08). */
export function definition(report: Report | undefined, key: string): string | undefined {
  const d = report?.definitions?.[key];
  return typeof d === 'string' ? d : undefined;
}

/** One total divided by another; null when either is missing or the divisor is 0. */
export const ratioOf = (a: number | null, b: number | null): number | null =>
  a === null || b === null || b === 0 ? null : a / b;

/** Change on the period before, in whole percent; null when there's nothing to compare. */
export function change(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Days added up into their Mondays' weeks (loss counts are weekly). */
export function byWeek(points: readonly ReportPoint[]): ReportPoint[] {
  const weeks = new Map<string, number>();
  for (const p of points) {
    const week = weekStartOf(p.x.slice(0, 10) as WatDate);
    weeks.set(week, (weeks.get(week) ?? 0) + p.y);
  }
  return [...weeks].map(([x, y]) => ({ x, y }));
}

/** The stores in a store comparison (every series is one store's sales), largest first. */
export function storeTotals(report: Report | undefined): { name: string; salesKobo: number }[] {
  return (report?.series ?? [])
    .map((s) => ({ name: s.key, salesKobo: s.points.reduce((n, p) => n + p.y, 0) }))
    .filter((s) => s.salesKobo > 0)
    .sort((a, b) => b.salesKobo - a.salesKobo);
}

const dayLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const shortDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const noon = (x: string) => new Date(`${x.slice(0, 10)}T12:00:00Z`);

/** "Sat 22" for a day; "17 Nov" for a week (bucket keys are WAT dates already). */
export const bucketLabel = (x: string, week = false): string =>
  (week ? shortDate : dayLabel).format(noon(x));

/** "5 Nov – 4 Dec" or "28 Nov–4 Dec". */
export function rangeLabel(from: string, to: string): string {
  if (from.slice(0, 7) === to.slice(0, 7))
    return `${String(noon(from).getUTCDate())}–${shortDate.format(noon(to))}`;
  return `${shortDate.format(noon(from))} – ${shortDate.format(noon(to))}`;
}

/** 0.0263 → "2.6%"; 0.71 → "71%". */
export function share(ratio: number): string {
  const tenths = Math.round(ratio * 1_000);
  return tenths < 100 && tenths !== 0
    ? `${String(Math.trunc(tenths / 10))}.${String(Math.abs(tenths) % 10)}%`
    : `${String(Math.round(ratio * 100))}%`;
}

/** Axis money: ₦2.8m, ₦212k, ₦950. */
export function nairaShort(kobo: number): string {
  const n = kobo / 100;
  if (n >= 10_000_000) return `₦${String(Math.round(n / 1_000_000))}m`;
  if (n >= 1_000_000) {
    const tenths = Math.round(n / 100_000);
    return `₦${String(Math.trunc(tenths / 10))}.${String(tenths % 10)}m`;
  }
  if (n >= 1_000) return `₦${String(Math.round(n / 1_000))}k`;
  return `₦${String(Math.round(n))}`;
}
