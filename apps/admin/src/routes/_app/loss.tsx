// Loss and exit checks (Admin-A08, SA-Loss; 11.1, EX-08, D-21): every pilot store's categories for
// the last full week counted against baseline and agreed margin, checker patterns, exit checks by
// store, mismatches at every store's exits and the weekly loss counts, for a period, from the
// platform loss report (gap 95).
import { SelectField, SkeletonTable, StatusChip, type TableColumn } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  byWeek,
  DEFAULT_PERIOD,
  isPeriod,
  list,
  nairaShort,
  PERIODS,
  periodRange,
  platformQuery,
  previousRange,
  rangeLabel,
  series,
  share,
  total,
  type CheckerAlert,
  type ExitByStore,
  type LossCategory,
  type Period,
} from '../../features/insights/insights.ts';
import {
  barOf,
  countTile,
  MISMATCH_LIMIT,
  Tiles,
  TitledTable,
  type PanelData,
} from '../../features/insights/Panel.tsx';
import { en } from '../../i18n/en.ts';
import { calendarDate, naira, percentOfBps, watDayTime } from '../../lib/format.ts';

const t = en.loss;
const a = en.analytics;

const pctOfBps = (bps: number | null) => (bps === null ? '—' : `${percentOfBps(bps)}%`);
const pct = (x: number | null) => (x === null ? '—' : share(x));

const categoryColumns: TableColumn<LossCategory>[] = [
  {
    id: 'category',
    header: t.categories.category,
    cell: (c) => (
      <span className="flex flex-col">
        <span className="font-semibold">{`${c.storeName ?? c.branchName} · ${c.categoryName}`}</span>
        <span className="t-d-caption text-muted">{c.branchName}</span>
      </span>
    ),
  },
  {
    id: 'loss',
    header: t.categories.loss,
    align: 'right',
    cell: (c) => (c.lossKobo === null ? '—' : naira(c.lossKobo)),
  },
  {
    id: 'rate',
    header: t.categories.rate,
    align: 'right',
    cell: (c) => (
      <span className={c.status === 'over' ? 'font-semibold text-status-error-text' : ''}>
        {pctOfBps(c.lossRateBps)}
      </span>
    ),
  },
  {
    id: 'allowed',
    header: t.categories.allowed,
    align: 'right',
    cell: (c) => pctOfBps(c.allowedBps),
  },
  {
    id: 'status',
    header: t.categories.status,
    cell: (c) =>
      c.status === 'over' ? (
        <StatusChip status="failed" label={t.categories.statuses.over} size="sm" />
      ) : c.status === 'within' ? (
        <StatusChip status="clear" label={t.categories.statuses.within} size="sm" />
      ) : (
        <StatusChip status="draft" label={t.categories.statuses[c.status]} size="sm" />
      ),
  },
];

const exitColumns: TableColumn<ExitByStore>[] = [
  {
    id: 'store',
    header: t.exits.store,
    cell: (s) => <span className="font-semibold">{s.name}</span>,
  },
  {
    id: 'checks',
    header: t.exits.checks,
    align: 'right',
    cell: (s) => s.checks.toLocaleString('en-NG'),
  },
  {
    id: 'flagged',
    header: t.exits.flagged,
    align: 'right',
    cell: (s) => (s.checks === 0 ? '—' : share(s.flagged / s.checks)),
  },
  { id: 'random', header: t.exits.random, align: 'right', cell: (s) => pct(s.randomRate) },
  {
    id: 'mismatch',
    header: t.exits.mismatch,
    align: 'right',
    cell: (s) => (
      <span
        className={
          s.mismatchRate !== null && s.mismatchRate > MISMATCH_LIMIT
            ? 'font-semibold text-status-error-text'
            : ''
        }
      >
        {pct(s.mismatchRate)}
      </span>
    ),
  },
  {
    id: 'time',
    header: t.exits.time,
    align: 'right',
    cell: (s) => (s.medianSecondsToExit === null ? '—' : t.exits.duration(s.medianSecondsToExit)),
  },
];

/** Checks weighted by store: one rate across every store's checks. */
function across(stores: ExitByStore[], rate: (s: ExitByStore) => number | null): number | null {
  const counted = stores.filter((s) => rate(s) !== null && s.checks > 0);
  const checks = counted.reduce((n, s) => n + s.checks, 0);
  return checks === 0 ? null : counted.reduce((n, s) => n + (rate(s) ?? 0) * s.checks, 0) / checks;
}

function CheckerAlerts({ alerts }: { alerts: CheckerAlert[] }) {
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-5">
      <div className="flex flex-col">
        <h2 className="t-d-h3 m-0">{t.alerts.title}</h2>
        <span className="t-d-caption text-muted">{t.alerts.sub}</span>
      </div>
      {alerts.length === 0 ? (
        <p className="t-d-body m-0 text-secondary">{t.alerts.none}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {alerts.map((x) => (
            <li
              key={`${x.checkerId}|${x.signal}`}
              className="flex flex-col gap-1 border-t border-subtle pt-3 first:border-t-0 first:pt-0"
            >
              <span className="t-d-label">{x.checkerName}</span>
              <span className="t-d-caption text-muted">
                {t.alerts.where(x.storeName, x.branchName, watDayTime(x.raisedAt))}
              </span>
              <span className="t-d-body">{t.alerts.signals[x.signal] ?? x.signal}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface Search {
  span?: Period;
}

function Loss() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const period = search.span ?? DEFAULT_PERIOD;
  const [now] = useState(() => new Date());
  const range = periodRange(period, now);
  const current = useQuery(platformQuery('loss', range));
  const previous = useQuery(platformQuery('loss', previousRange(period, range)));

  const body = () => {
    if (current.isError)
      return (
        <ErrorScreen
          error={current.error}
          onRetry={() => void current.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      );
    const r = current.data;
    if (r === undefined) return <SkeletonTable label={t.loading} rows={6} />;
    const d: PanelData = { report: r, previous: previous.data, before: a.before[period] };
    const lossKobo = total(r, 'loss_kobo') ?? 0;
    const weeks = byWeek(series(r, 'loss_kobo')).filter((w) => w.y > 0).length;
    const categories = list<LossCategory>(r, 'categories');
    const over = categories.filter((c) => c.status === 'over');
    const exits = list<ExitByStore>(r, 'byStore');
    const alerts = list<CheckerAlert>(r, 'checkerAlerts');
    const weekStart = r.totals.lossWeekStart;
    const mismatchRate = across(exits, (s) => s.mismatchRate);
    const randomRate = across(exits, (s) => s.randomRate);
    return (
      <div className="flex flex-col gap-4 xl:gap-6">
        <Tiles
          before={a.before[period]}
          href="/loss"
          tiles={[
            {
              key: 'over',
              label: t.over,
              value: categories.length === 0 ? null : t.overValue(over.length, categories.length),
              sub:
                categories.length === 0
                  ? t.noCategories
                  : over.length === 0
                    ? t.overNone
                    : over
                        .map((c) => `${c.storeName ?? c.branchName} · ${c.categoryName}`)
                        .join(', '),
              definition: t.overDef,
              alert: over.length > 0,
            },
            {
              key: 'mismatch_rate',
              label: t.mismatchRate,
              value: mismatchRate === null ? null : share(mismatchRate),
              sub: t.mismatchRateSub,
              definition: t.mismatchRateDef,
              alert: mismatchRate !== null && mismatchRate > MISMATCH_LIMIT,
            },
            {
              key: 'random_rate',
              label: t.random,
              value: randomRate === null ? null : share(randomRate),
              sub: t.randomSub,
              definition: t.randomDef,
            },
            {
              key: 'alerts',
              label: t.alerts.tile,
              value: String(alerts.length),
              sub: t.alerts.tileSub,
              definition: t.alerts.tileDef,
            },
          ]}
        />
        <TitledTable
          title={t.categories.title}
          sub={
            typeof weekStart === 'string'
              ? t.categories.sub(calendarDate(weekStart))
              : t.categories.subNone
          }
          columns={categoryColumns}
          rows={categories}
          rowKey={(c) => `${c.branchId}|${c.categoryId}`}
          empty={t.categories.empty}
          minWidth={720}
        />
        <TitledTable
          title={t.exits.title}
          sub={t.exits.sub}
          columns={exitColumns}
          rows={exits}
          rowKey={(s) => s.organisationId}
          empty={t.exits.empty}
          minWidth={760}
        />
        <Tiles
          before={a.before[period]}
          href="/loss"
          tiles={[
            countTile(d, 'mismatches', t.mismatches, { upIsGood: false }),
            countTile(d, 'loss_kobo', t.lossCounted, { upIsGood: false, money: true }),
            {
              key: 'per_week',
              label: t.perWeek,
              // Whole naira: an average to the kobo reads as more exact than a stock count is.
              value: weeks === 0 ? null : naira(Math.round(lossKobo / weeks / 100) * 100),
              sub: weeks === 0 ? t.noCounts : t.perWeekSub(weeks),
              definition: t.perWeekDef,
            },
          ]}
        />
        <CheckerAlerts alerts={alerts} />
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
          {barOf(r, 'mismatches', t.mismatchChart, t.mismatchSummary(total(r, 'mismatches') ?? 0), {
            sub: t.mismatchSub,
          })}
          {barOf(r, 'loss_kobo', t.lossChart, t.lossSummary(naira(lossKobo)), {
            sub: t.lossSub,
            week: true,
            format: nairaShort,
          })}
        </div>
      </div>
    );
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">
            {t.sub(a.periodLower[period], rangeLabel(range.from, range.to))}
          </span>
        </div>
        <SelectField
          label={a.periodLabel}
          className="w-[200px]"
          value={period}
          onChange={(e) => {
            const span = e.target.value as Period;
            void navigate({
              to: '/loss',
              search: span === DEFAULT_PERIOD ? {} : { span },
              replace: true,
            });
          }}
        >
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {a.periods[p]}
            </option>
          ))}
        </SelectField>
      </div>
      {body()}
      <span className="t-d-caption text-muted">{t.note}</span>
    </main>
  );
}

export const Route = createFileRoute('/_app/loss')({
  validateSearch: (s: Record<string, unknown>): Search =>
    isPeriod(s.span) && s.span !== DEFAULT_PERIOD ? { span: s.span } : {},
  component: Loss,
});
