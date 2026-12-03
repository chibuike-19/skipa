// Analytics data (SD-Analytics, 13.3, AN-08–10, SD-07): the period a report covers, its query, and
// the previous period of the same length for comparisons. Every figure is the API's; the dashboard
// only compares two of them or divides one total by another (rates the API doesn't send).
import { unwrap } from '@skipa/api-client';
import { weekStartOf } from '@skipa/domain/reports';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api.ts';

/** Tabs in the canvas's order; `exit` is the API's `exit_loss`. */
export const REPORTS = [
  'traffic',
  'funnel',
  'sales',
  'products',
  'exit',
  'payments',
  'shoppers',
  'support',
] as const;
export type ReportTab = (typeof REPORTS)[number];

export type ApiReport =
  'traffic' | 'funnel' | 'sales' | 'products' | 'exit_loss' | 'payments' | 'shoppers' | 'support';

export const apiReport = (tab: ReportTab): ApiReport => (tab === 'exit' ? 'exit_loss' : tab);

export const PERIODS = ['today', '7d', '30d', '12w'] as const;
export type Period = (typeof PERIODS)[number];
export const DEFAULT_PERIOD: Period = '7d';

export type Granularity = 'hour' | 'day' | 'week';

export interface Range {
  from: WatDate;
  to: WatDate;
  granularity: Granularity;
}

/** The WAT days a period covers, and how it's bucketed (hour for today, week for 12 weeks). */
export function periodRange(period: Period, now: Date): Range {
  const today = watDate(now);
  switch (period) {
    case 'today':
      return { from: today, to: today, granularity: 'hour' };
    case '7d':
      return { from: addWatDays(today, -6), to: today, granularity: 'day' };
    case '30d':
      return { from: addWatDays(today, -29), to: today, granularity: 'day' };
    case '12w':
      return { from: addWatDays(weekStartOf(today), -77), to: today, granularity: 'week' };
  }
}

/** The period before, of the same length (for today: the same day last week). */
export function previousRange(period: Period, range: Range): Range {
  const back = period === 'today' ? 7 : period === '7d' ? 7 : period === '30d' ? 30 : 84;
  const to = period === '12w' ? addWatDays(range.from, -1) : addWatDays(range.to, -back);
  return { from: addWatDays(range.from, -back), to, granularity: range.granularity };
}

export interface ReportPoint {
  x: string;
  y: number;
}
export interface ReportSeries {
  key: string;
  points: ReportPoint[];
}
export interface Report {
  report: string;
  from: string;
  to: string;
  branchId?: string | null;
  series: ReportSeries[];
  totals: Record<string, unknown>;
  definitions?: Record<string, unknown>;
}

export const reportQuery = (tab: ReportTab, range: Range, branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'analytics', tab, range.from, range.to, range.granularity, branchId],
    queryFn: async (): Promise<Report> =>
      await unwrap<Report>(
        api.GET('/v1/store/analytics/{report}', {
          params: {
            path: { report: apiReport(tab) },
            query: {
              from: range.from,
              to: range.to,
              granularity: range.granularity,
              ...(branchId === null ? {} : { branchId }),
            },
          },
        }),
      ),
    staleTime: 60_000,
  });

/** A number in a report's totals, or null when absent or not a number. */
export function total(report: Report | undefined, key: string): number | null {
  const v = report?.totals[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function series(report: Report | undefined, key: string): ReportPoint[] {
  return report?.series.find((s) => s.key === key)?.points ?? [];
}

/** The API's metric definition (AN-08). */
export function definition(report: Report | undefined, key: string): string | undefined {
  const d = report?.definitions?.[key];
  return typeof d === 'string' ? d : undefined;
}

/** Change from the previous period, in whole percent; null when there's nothing to compare. */
export function change(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

const dayLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const weekLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "14:00", "Sat 22", "17 Nov" (bucket keys are WAT already). */
export function bucketLabel(x: string, granularity: Granularity): string {
  if (granularity === 'hour') return x.slice(11, 16);
  const date = new Date(`${x.slice(0, 10)}T12:00:00Z`);
  return granularity === 'day' ? dayLabel.format(date) : weekLabel.format(date);
}

/** "16–22 Nov" or "22 Nov" for a WAT range (for the page's subtitle). */
export function rangeLabel(from: string, to: string): string {
  const f = new Date(`${from}T12:00:00Z`);
  const t = new Date(`${to}T12:00:00Z`);
  if (from === to) return weekLabel.format(t);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return sameMonth
    ? `${String(f.getUTCDate())}–${weekLabel.format(t)}`
    : `${weekLabel.format(f)} – ${weekLabel.format(t)}`;
}

// ---- loss (pilot stores: SD-07, D-21) ------------------------------------------------------------

export type LossStatus = 'within' | 'over' | 'no_baseline' | 'no_count' | 'no_sales';

export interface LossCategory {
  branchId: string;
  branchName: string;
  categoryId: string;
  categoryName: string;
  lossKobo: number | null;
  skipaSalesKobo: number | null;
  lossRateBps: number | null;
  allowedBps: number | null;
  status: LossStatus;
}

export interface LossReport {
  weekStart: string;
  categories: LossCategory[];
  over: number;
  series: ReportSeries[];
}

export const lossQuery = (weekStart: string | undefined) =>
  queryOptions({
    queryKey: ['store', 'loss-report', weekStart ?? 'last'],
    queryFn: async (): Promise<LossReport> => {
      const r = await unwrap<Report>(
        api.GET('/v1/store/loss-report', {
          params: { query: weekStart === undefined ? {} : { weekStart } },
        }),
      );
      const t = r.totals as { weekStart?: unknown; categories?: unknown; over?: unknown };
      return {
        weekStart: typeof t.weekStart === 'string' ? t.weekStart : r.from,
        categories: Array.isArray(t.categories) ? (t.categories as LossCategory[]) : [],
        over: typeof t.over === 'number' ? t.over : 0,
        series: r.series,
      };
    },
    staleTime: 60_000,
  });

/** 120 → "1.20%". */
export const percentBps = (bps: number): string =>
  `${String(Math.trunc(bps / 100))}.${String(Math.abs(bps) % 100).padStart(2, '0')}%`;

/** The Monday a week's count is due for: the last full week. */
export const lastFullWeek = (now: Date): WatDate => addWatDays(weekStartOf(watDate(now)), -7);

export function useRecordLossCount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      branchId: string;
      categoryId: string;
      weekStart: string;
      lossKobo: number;
    }) => {
      await unwrap(api.POST('/v1/store/loss-counts', { body: input }));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['store', 'loss-report'] }),
  });
}
