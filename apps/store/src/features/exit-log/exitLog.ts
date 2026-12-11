// Exit check log data (SD-Exit, EX-06, EX-08): the checks for a period (from the start of a WAT
// day), for the branch in view or all of head office's branches; every page is fetched so the
// figures above the table count the whole period, and one checker's checks are picked out here so
// they can be set against the branch. Checker signals for the banner and the comparison panel.
import { unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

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

export const exitLogQuery = (branchId: string | null, period: Period, now: Date) => {
  // The start moves at WAT midnight only, so the key is stable through the day.
  const from = periodStart(period, now).toISOString();
  return queryOptions({
    queryKey: ['store', 'exit-checks', branchId ?? 'all', from] as const,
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

/**
 * One mismatch by ID, for an alert about a check the log on screen doesn't hold (an older one):
 * there is no endpoint for a single check, so the mismatches are read newest first until it is
 * found. Null when it isn't there.
 */
export const findMismatchQuery = (checkId: string) =>
  queryOptions({
    queryKey: ['store', 'exit-checks', 'mismatch', checkId] as const,
    queryFn: async (): Promise<ExitCheck | null> => {
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: Schema<'PageExitCheck'> = await unwrap(
          api.GET('/v1/store/exit-checks', {
            params: { query: { result: 'mismatch', ...(cursor === null ? {} : { cursor }) } },
          }),
        );
        const found = res.data.find((c) => c.id === checkId);
        if (found !== undefined) return found;
        cursor = res.nextCursor;
        if (cursor === null) break;
      }
      return null;
    },
  });

/** Mark a mismatch resolved, with what was done (EX-06). The API takes it once per check. */
export function useResolveMismatch(checkId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (note: string) =>
      unwrap(
        api.POST('/v1/store/exit-checks/{checkId}/resolve', {
          params: { path: { checkId } },
          body: { note },
        }),
      ),
    // Also after a failure: "already resolved" means the log on screen is out of date.
    onSettled: () => {
      for (const queryKey of [
        ['store', 'exit-checks'],
        ['store', 'alerts'],
        ['store', 'live'],
      ])
        void queryClient.invalidateQueries({ queryKey });
    },
  });
}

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
  /** Median time from payment to the start of the exit check, in seconds, or null. */
  medianToExitS: number | null;
}

function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export function exitStats(checks: readonly ExitCheck[]): ExitStats {
  const flagged = checks.filter((c) => c.decision === 'flagged');
  const decided = flagged.filter((c) => c.result === 'match' || c.result === 'mismatch');
  const flaggedMs = median(
    flagged.map((c) => c.durationMs).filter((d): d is number => typeof d === 'number'),
  );
  const toExitMs = median(
    checks.flatMap((c) =>
      typeof c.paidAt === 'string'
        ? [Math.max(0, Date.parse(c.startedAt) - Date.parse(c.paidAt))]
        : [],
    ),
  );
  return {
    checks: checks.length,
    flagged: flagged.length,
    flaggedShare: checks.length === 0 ? null : flagged.length / checks.length,
    mismatchRate:
      decided.length === 0
        ? null
        : decided.filter((c) => c.result === 'mismatch').length / decided.length,
    medianFlaggedS: flaggedMs === null ? null : Math.round(flaggedMs / 1000),
    medianToExitS: toExitMs === null ? null : Math.round(toExitMs / 1000),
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

/** The checkers in a log, by name, for the Checker filter. */
export function checkersIn(checks: readonly ExitCheck[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const c of checks) if (c.checkerId !== undefined) seen.set(c.checkerId, c.checkerName);
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** "2.6%" from basis points. */
export const bps = (n: number): string => `${onePlace.format(n / 100)}%`;
