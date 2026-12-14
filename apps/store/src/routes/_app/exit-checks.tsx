// Exit check log (Store-B04, SD-Exit, EX-06, EX-08): every check at the branch in view (or all of
// head office's branches) for a period, a page at a time, with the API's figures for the period, unusual checker patterns as
// signals ("Review checks" narrows the log to that checker and sets them against the branch),
// search by receipt or checker, and checker and result filters. A mismatch opens in a side panel to
// be marked resolved (`?check=`, which its alert links to). Updates from the stream like Live view.
import { Button, Feedback, Segmented, SelectField, SkeletonTable, TextField } from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { CheckerPanel } from '../../features/exit-log/CheckerPanel.tsx';
import {
  bps,
  exitLogQuery,
  exitSummaryQuery,
  NO_FIGURES,
  percent,
  PERIODS,
  RESULTS,
  signalsQuery,
  type CheckerSignal,
  type ExitLogFigures,
  type Period,
  type ResultFilter,
} from '../../features/exit-log/exitLog.ts';
import { ExitLogTable } from '../../features/exit-log/ExitLogTable.tsx';
import { MismatchPanel } from '../../features/exit-log/MismatchPanel.tsx';
import { storeChannel, useLiveUpdates } from '../../features/live/live.ts';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { useFlash } from '../../features/shell/flash.ts';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { en } from '../../i18n/en.ts';
import { useStaff } from '../../session.ts';

const x = en.exitLog;

interface Search {
  period?: Period;
  result?: ResultFilter;
  checker?: string;
  /** The mismatch open in the side panel. */
  check?: string;
}

const UPDATE_KEYS = [
  ['store', 'exit-checks'],
  ['store', 'exit-signals'],
] as const;

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="flex flex-col gap-[2px] rounded-lg border border-subtle bg-surface px-[18px] py-[14px]">
      <dt className="t-d-label text-secondary">{label}</dt>
      <dd className="m-0 flex flex-col">
        <span className="t-d-kpi">{value}</span>
        <span className="t-d-caption text-muted">{sub}</span>
      </dd>
    </div>
  );
}

function Stats({ figures, period }: { figures: ExitLogFigures; period: Period }) {
  const s = x.stats;
  return (
    <dl className="m-0 grid grid-cols-2 gap-4 xl:grid-cols-4">
      <Stat
        label={s.checks}
        value={figures.checks.toLocaleString('en-GB')}
        sub={x.periods[period]}
      />
      <Stat
        label={s.flagged}
        value={figures.checks === 0 ? s.none : percent(figures.flagged / figures.checks)}
        sub={s.flaggedSub(figures.flagged)}
      />
      <Stat
        label={s.mismatchRate}
        value={figures.mismatchRateBps === null ? s.none : bps(figures.mismatchRateBps)}
        sub={s.mismatchRateSub}
      />
      <Stat
        label={s.medianToExit}
        value={
          figures.medianPaymentToCheckSeconds === null
            ? s.none
            : x.seconds(figures.medianPaymentToCheckSeconds)
        }
        sub={s.medianToExitSub}
      />
    </dl>
  );
}

/** The signal's own figures where the API sends them, else its fixed wording. */
function signalWords(signal: CheckerSignal): string {
  const m = signal.metrics;
  const f = x.signal.figures;
  switch (signal.signal) {
    case 'low_mismatch_rate':
      if (m.mismatchRateBps !== undefined && m.branchMismatchRateBps !== undefined)
        return f.mismatch(bps(m.mismatchRateBps), bps(m.branchMismatchRateBps));
      break;
    case 'fast_flagged_checks':
      if (m.flaggedChecks !== undefined && m.medianDurationMs !== undefined)
        return f.flagged(m.flaggedChecks, x.seconds(Math.round(m.medianDurationMs / 1000)));
      break;
    case 'large_basket_not_weighed':
      if (m.largeBaskets !== undefined && m.notWeighed !== undefined)
        return f.weighed(m.notWeighed, m.largeBaskets);
      break;
  }
  return x.signal.body[signal.signal];
}

function Signal({ signal, onReview }: { signal: CheckerSignal; onReview: () => void }) {
  return (
    <section
      aria-label={x.signal.title(signal.name)}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-[14px] max-md:grid-cols-1 max-md:justify-items-start rounded-lg border border-status-info bg-status-info-bg px-5 py-[14px]"
    >
      <span className="flex flex-col gap-[2px]">
        <b className="t-d-label">{x.signal.title(signal.name)}</b>
        <span className="t-d-body text-secondary">
          {signalWords(signal)} {x.signal.note}
        </span>
      </span>
      <Button variant="secondary" size="sm" label={x.signal.review} onClick={onReview} />
    </section>
  );
}

function ExitChecks() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const period = search.period ?? 'week';
  const checker = search.checker ?? null;
  const now = useMinute();
  // Typing waits a moment before it searches.
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(typed.trim());
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [typed]);
  const [done, setDone] = useFlash();
  const view = { branchId: scope.branchId, period, checker };
  const log = useInfiniteQuery(exitLogQuery({ ...view, result: search.result, q }, now));
  const summary = useQuery(exitSummaryQuery(view, now));
  const signals = useQuery(signalsQuery(scope.branchId));
  useLiveUpdates(storeChannel(scope.branchId, staff?.organisationId), UPDATE_KEYS);

  if (staff === null) return null;
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;
  const set = (next: Partial<Search>) => {
    void navigate({ to: '/exit-checks', search: { ...search, ...next }, replace: true });
  };

  const rows = log.data?.pages.flatMap((page) => page.data) ?? [];
  const checkers = summary.data?.checkers ?? [];
  // A chosen checker's own figures; none when they have no checks in the period.
  const figures =
    (checker === null ? summary.data?.total : checkers.find((c) => c.id === checker)?.figures) ??
    NO_FIGURES;
  // How many checks the filters match, where the summary says: not while searching.
  const matching =
    !summary.isSuccess || q !== ''
      ? null
      : search.result === undefined
        ? figures.checks
        : figures.byResult[search.result];
  const retry = () => {
    void log.refetch();
    void summary.refetch();
  };
  const signal = checker === null ? undefined : signals.data?.find((s) => s.userId === checker);
  const checkerName =
    checker === null
      ? null
      : (signal?.name ?? checkers.find((c) => c.id === checker)?.name ?? null);
  const branchName =
    scope.branchId === null
      ? (id: string) => scope.branches.find((b) => b.id === id)?.name ?? x.none
      : null;

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{x.title}</h1>
          <span className="t-d-body text-secondary">{x.sub(where)}</span>
        </div>
        <ExportButton datasets={['exit_checks']} period={period} />
      </div>

      {done !== null && <Feedback kind="toast" tone="success" title={done} />}

      {summary.isSuccess && <Stats figures={figures} period={period} />}
      {summary.isError && !log.isError && (
        <Feedback
          kind="alert"
          tone="error"
          title={x.figuresFailed}
          action={{ label: x.retry, onClick: () => void summary.refetch() }}
        />
      )}

      {checker === null &&
        (signals.data ?? []).map((s) => (
          <Signal
            key={`${s.userId}-${s.signal}`}
            signal={s}
            onReview={() => {
              set({ checker: s.userId });
            }}
          />
        ))}

      {checker !== null && summary.isSuccess && (
        <CheckerPanel
          name={checkerName ?? x.none}
          period={x.periods[period]}
          signal={signal}
          mine={figures}
          branch={summary.data.total}
          checkers={checkers.length}
          fastest={summary.data.fastestFlagged}
        />
      )}

      {checker !== null && (
        <Feedback
          kind="banner"
          tone="info"
          title={x.filteredBy(checkerName ?? x.none)}
          action={{
            label: x.showAll,
            onClick: () => {
              set({ checker: undefined });
            },
          }}
        />
      )}

      <div className="sk-filters flex flex-wrap items-end gap-3">
        <TextField
          kind="search"
          label={x.search}
          placeholder={x.searchPlaceholder}
          className="max-w-[380px] flex-[1_1_300px]"
          maxLength={100}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
        <SelectField
          label={x.resultLabel}
          className="w-[200px]"
          value={search.result ?? ''}
          onChange={(e) => {
            const v = e.target.value as ResultFilter | '';
            set({ result: v === '' ? undefined : v });
          }}
        >
          <option value="">{x.allResults}</option>
          {RESULTS.map((r) => (
            <option key={r} value={r}>
              {x.results[r]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={x.checkerLabel}
          className="w-[200px]"
          value={checker ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            set({ checker: v === '' ? undefined : v });
          }}
        >
          <option value="">{x.allCheckers}</option>
          {checkers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <Segmented
          label={x.periodLabel}
          className="mb-[2px]"
          items={PERIODS.map((p) => ({ value: p, label: x.periods[p] }))}
          value={period}
          onValueChange={(v) => {
            set({ period: v as Period });
          }}
        />
      </div>

      {log.isError ? (
        <ErrorScreen error={log.error} onRetry={retry} onHome={retry} />
      ) : log.isPending ? (
        <SkeletonTable label={x.loading} rows={6} />
      ) : (
        <ExitLogTable
          checks={rows}
          now={now}
          branchName={branchName}
          filtered={checker !== null || search.result !== undefined || q !== ''}
          onReview={(c) => {
            set({ check: c.id });
          }}
          footer={
            rows.length === 0 ? undefined : (
              <div className="flex min-h-[40px] w-full flex-wrap items-center justify-between gap-3">
                <span className="t-d-caption text-muted">
                  {matching === null ? '' : x.showing(rows.length, Math.max(matching, rows.length))}
                </span>
                {log.hasNextPage && (
                  <Button
                    variant="tertiary"
                    size="sm"
                    label={x.loadMore}
                    loading={log.isFetchingNextPage}
                    onClick={() => void log.fetchNextPage()}
                  />
                )}
              </div>
            )
          }
        />
      )}

      {search.check !== undefined && !log.isPending && (
        <MismatchPanel
          key={search.check}
          checkId={search.check}
          loaded={rows.find((c) => c.id === search.check)}
          now={now}
          branchName={branchName}
          who={staff.name}
          mayResolve={staff.permissions.includes('exit_log.resolve')}
          onClose={() => {
            set({ check: undefined });
          }}
          onDone={(receipt) => {
            setDone(x.resolve.done(receipt));
            set({ check: undefined });
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/exit-checks')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(PERIODS.includes(s.period as Period) && s.period !== 'week'
      ? { period: s.period as Period }
      : {}),
    ...(RESULTS.includes(s.result as ResultFilter) ? { result: s.result as ResultFilter } : {}),
    ...(typeof s.checker === 'string' && /^[0-9a-f-]{36}$/i.test(s.checker)
      ? { checker: s.checker }
      : {}),
    ...(typeof s.check === 'string' && /^[0-9a-f-]{36}$/i.test(s.check) ? { check: s.check } : {}),
  }),
  component: ExitChecks,
});
