// Exit check log data (SD-Exit, EX-06, EX-08): the checks for a period (from the start of a WAT
// day), for the branch in view or all of head office's branches, optionally one checker's; every
// page is fetched so the figures above the table count the whole period. Checker signals for the
// banner.
import { unwrap, type Schema } from '@skipa/api-client';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type ExitCheck = Schema<'ExitCheck'>;
export type CheckerSignal = Schema<'CheckerSignal'>;

export const PERIODS = ['today', 'week', 'month'] as const;
export type Period = (typeof PERIODS)[number];
const DAYS: Record<Period, number> = { today: 1, week: 7, month: 30 };

const DAY_MS = 86_400_000;
const WAT_OFFSET_MS = 3_600_000;

/** Midnight WAT, `days - 1` days before today: the period's first instant. */
export function periodStart(period: Period, now: Date): Date {
  const local = now.getTime() + WAT_OFFSET_MS;
  const midnight = local - (local % DAY_MS) - WAT_OFFSET_MS;
  return new Date(midnight - (DAYS[period] - 1) * DAY_MS);
}

const MAX_PAGES = 20;

export const exitLogQuery = (
  branchId: string | null,
  period: Period,
  checkerId: string | null,
  now: Date,
) => {
  // The start moves at WAT midnight only, so the key is stable through the day.
  const from = periodStart(period, now).toISOString();
  return queryOptions({
    queryKey: ['store', 'exit-checks', branchId ?? 'all', from, checkerId ?? 'all'] as const,
    queryFn: async () => {
      const all: ExitCheck[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: Schema<'PageExitCheck'> = await unwrap(
          api.GET('/v1/store/exit-checks', {
            params: {
              query: {
                from,
                ...(branchId === null ? {} : { branchId }),
                ...(checkerId === null ? {} : { checkerId }),
                ...(cursor === null ? {} : { cursor }),
              },
            },
          }),
        );
        all.push(...res.data);
        cursor = res.nextCursor;
        if (cursor === null) break;
      }
      return all;
    },
    staleTime: 0,
  });
};

export const signalsQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'exit-signals', branchId ?? 'all'] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/exit-checks/signals', {
          params: { query: branchId === null ? {} : { branchId } },
        }),
      ),
  });

export interface ExitStats {
  checks: number;
  flagged: number;
  /** Share of checks flagged, 0–1, or null with no checks. */
  flaggedShare: number | null;
  /** Mismatches among flagged checks that reached a result (match or mismatch), or null. */
  mismatchRate: number | null;
  /** Median time to check a flagged basket, in seconds, or null. */
  medianFlaggedS: number | null;
}

export function exitStats(checks: readonly ExitCheck[]): ExitStats {
  const flagged = checks.filter((c) => c.decision === 'flagged');
  const decided = flagged.filter((c) => c.result === 'match' || c.result === 'mismatch');
  const durations = flagged
    .map((c) => c.durationMs)
    .filter((d): d is number => typeof d === 'number')
    .sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const median =
    durations.length === 0
      ? null
      : durations.length % 2 === 1
        ? (durations[mid] ?? 0)
        : ((durations[mid - 1] ?? 0) + (durations[mid] ?? 0)) / 2;
  return {
    checks: checks.length,
    flagged: flagged.length,
    flaggedShare: checks.length === 0 ? null : flagged.length / checks.length,
    mismatchRate:
      decided.length === 0
        ? null
        : decided.filter((c) => c.result === 'mismatch').length / decided.length,
    medianFlaggedS: median === null ? null : Math.round(median / 1000),
  };
}

const twoPlaces = new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const onePlace = new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** "9.51" from grams, and the difference from the expected weight, "+1.0%". */
export function weighed(check: ExitCheck): { kg: string; diff: string | null } | null {
  const actual = check.actualWeightGrams;
  if (actual === null || actual === undefined) return null;
  const kg = twoPlaces.format(actual / 1000);
  const expected = check.expectedWeightGrams;
  if (expected === null || expected === undefined || expected === 0) return { kg, diff: null };
  const pct = ((actual - expected) / expected) * 100;
  return { kg, diff: `${pct >= 0 ? '+' : '−'}${onePlace.format(Math.abs(pct))}%` };
}

/** "15.8%" */
export const percent = (share: number): string => `${onePlace.format(share * 100)}%`;
