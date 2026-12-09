// Platform analytics (Admin-A08, SA-Analytics; 13.4, AN-08–10): every store's figures together,
// from Skipa's own records, for a period, in the canvas's six reports plus Skipa home. Each tile
// carries its definition and change on the period before; each chart reads as a table. Retention
// reads the growth report's weekly cohorts (gap 91). Read with `admin.read` (support agents too).
//
// Adoption per store shows "Not measured": Skipa has no till transaction counts to divide by (the
// API sends null). "Export" comes with exports later.
import { SelectField, SkeletonTable, Tabs } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  DEFAULT_PERIOD,
  isPeriod,
  isTab,
  PERIODS,
  periodRange,
  platformQuery,
  previousRange,
  rangeLabel,
  TAB_LIST,
  TABS,
  type Period,
  type Tab,
} from '../../features/insights/insights.ts';
import { analyticsPanel, Tiles } from '../../features/insights/Panel.tsx';
import { en } from '../../i18n/en.ts';

const a = en.analytics;

interface Search {
  span?: Period;
}

function Analytics() {
  const navigate = useNavigate();
  const tab = Route.useParams().report as Tab;
  const search = Route.useSearch();
  const period = search.span ?? DEFAULT_PERIOD;
  const [now] = useState(() => new Date());
  const range = periodRange(period, now);
  const current = useQuery(platformQuery(TABS[tab], range));
  const previous = useQuery(platformQuery(TABS[tab], previousRange(period, range)));

  const go = (report: Tab, span: Period) => {
    void navigate({
      to: '/analytics/$report',
      params: { report },
      search: span === DEFAULT_PERIOD ? {} : { span },
      replace: true,
    });
  };

  const body = () => {
    if (current.isError)
      return (
        <ErrorScreen
          error={current.error}
          onRetry={() => void current.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      );
    if (current.data === undefined) return <SkeletonTable label={a.loading} rows={6} />;
    const { tiles, charts, wide } = analyticsPanel(tab, {
      report: current.data,
      previous: previous.data,
      before: a.before[period],
    });
    return (
      <div className="flex flex-col gap-4 xl:gap-6">
        <Tiles tiles={tiles} before={a.before[period]} href={`/analytics/${tab}`} />
        {wide}
        {charts.length > 0 && (
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">{charts}</div>
        )}
      </div>
    );
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{a.title}</h1>
          <span className="t-d-body text-secondary">
            {a.sub(a.periodLower[period], rangeLabel(range.from, range.to))}
          </span>
        </div>
        <SelectField
          label={a.periodLabel}
          className="w-[200px]"
          value={period}
          onChange={(e) => {
            go(tab, e.target.value as Period);
          }}
        >
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {a.periods[p]}
            </option>
          ))}
        </SelectField>
      </div>
      <Tabs
        label={a.tabsLabel}
        items={TAB_LIST.map((t) => ({ value: t, label: a.tabs[t] }))}
        value={tab}
        onValueChange={(next) => {
          go(next as Tab, period);
        }}
      >
        <div className="flex flex-col gap-4">
          {body()}
          <span className="t-d-caption text-muted">{a.footnote}</span>
        </div>
      </Tabs>
    </main>
  );
}

export const Route = createFileRoute('/_app/analytics/$report')({
  validateSearch: (s: Record<string, unknown>): Search =>
    isPeriod(s.span) && s.span !== DEFAULT_PERIOD ? { span: s.span } : {},
  beforeLoad: ({ params }) => {
    // The API's loss report has its own page.
    if (params.report === 'loss') throw redirect({ to: '/loss', replace: true });
    // Engagement stood in for Retention before the cohorts came (gap 91).
    if (params.report === 'engagement')
      throw redirect({ to: '/analytics/$report', params: { report: 'retention' }, replace: true });
    if (!isTab(params.report))
      throw redirect({ to: '/analytics/$report', params: { report: 'growth' }, replace: true });
  },
  component: Analytics,
});
