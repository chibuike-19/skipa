// Loss and exit checks (Admin-A08, SA-Loss; 11.1, EX-08, D-21): mismatches at every store's exits
// and the pilot stores' weekly loss counts, for a period, from the platform loss report.
//
// Not shown, for want of contract fields (progress log, gap 95): each pilot store's categories
// against baseline and agreed margin, checker patterns, and exit checks by store (checks, flagged,
// random rate, mismatch rate, time to exit). The store's own dashboard shows its categories.
import { SelectField, SkeletonTable } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  byWeek,
  DEFAULT_PERIOD,
  isPeriod,
  nairaShort,
  PERIODS,
  periodRange,
  platformQuery,
  previousRange,
  rangeLabel,
  series,
  total,
  type Period,
} from '../../features/insights/insights.ts';
import { barOf, countTile, Tiles, type PanelData } from '../../features/insights/Panel.tsx';
import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';

const t = en.loss;
const a = en.analytics;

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
    return (
      <div className="flex flex-col gap-4 xl:gap-6">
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
