// Exit check log data (SD-Exit, EX-06, EX-08): the checks for a period (from the start of a WAT
// day), for the branch in view or all of head office's branches, a page at a time, searched and
// filtered by the API. The figures above the table come from the API's summary, so they count the
// whole period however much of the log is loaded. Checker signals for the banner and the
// comparison panel.
import { unwrap, type Schema } from '@skipa/api-client';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../../api.ts';

export type ExitCheck = Schema<'ExitCheck'>;
export type CheckerSignal = Schema<'CheckerSignal'>;
export type ExitLogFigures = Schema<'ExitLogFigures'>;

export const RESULTS = ['clear', 'match', 'mismatch', 'invalid', 'abandoned', 'open'] as const;
export type ResultFilter = (typeof RESULTS)[number];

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

export interface LogFilter {
  branchId: string | null;
  period: Period;
  checker: string | null;
  result?: ResultFilter | undefined;
  /** Part of a receipt number or a checker's name. */
  q: string;
}

// The period's start moves at WAT midnight only, so the keys are stable through the day.
export const exitLogQuery = ({ branchId, period, checker, result, q }: LogFilter, now: Date) => {
  const filter = {
    from: periodStart(period, now).toISOString(),
    ...(branchId === null ? {} : { branchId }),
    ...(checker === null ? {} : { checkerId: checker }),
    ...(result === undefined ? {} : { result }),
    ...(q === '' ? {} : { q }),
  };
  return infiniteQueryOptions({
    queryKey: ['store', 'exit-checks', 'log', filter] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/exit-checks', {
          params: { query: { ...filter, ...(pageParam === null ? {} : { cursor: pageParam }) } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });
};

/** The period's figures, in total and per checker, and a checker's fastest flagged checks. */
export const exitSummaryQuery = (
  { branchId, period, checker }: Pick<LogFilter, 'branchId' | 'period' | 'checker'>,
  now: Date,
) => {
  const from = periodStart(period, now).toISOString();
  return queryOptions({
    queryKey: ['store', 'exit-checks', 'summary', branchId ?? 'all', from, checker] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/exit-checks/summary', {
          params: {
            query: {
              from,
              ...(branchId === null ? {} : { branchId }),
              ...(checker === null ? {} : { checkerId: checker }),
            },
          },
        }),
      ),
    staleTime: 0,
  });
};

export const NO_FIGURES: ExitLogFigures = {
  checks: 0,
  flagged: 0,
  byResult: { clear: 0, match: 0, mismatch: 0, invalid: 0, abandoned: 0, open: 0 },
  mismatchRateBps: null,
  medianFlaggedCheckSeconds: null,
  medianPaymentToCheckSeconds: null,
};

/** How far back an alert's mismatch is looked for: 20 pages of mismatches. */
const MAX_PAGES = 20;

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

/** "2.6%" from basis points. */
export const bps = (n: number): string => `${onePlace.format(n / 100)}%`;
