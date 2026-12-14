// Analytics (Store-B07, SD-Analytics; 13.3, AN-08–10, SD-07): the store's own figures from Skipa's
// records, for the branch in view and a period, in eight reports. Each tile carries its definition
// and change on the period before; each chart reads as a table. Pilot stores also see the weekly
// loss report on Exit and loss, and count a week's loss there; paid-plan stores never see it
// (CS-07). `/analytics/loss` (the Monday loss email's link) and `/loss-report` open that tab.
//
// Not shown, for want of contract fields (progress log, F5 gaps): QR scan locations, why carts
// stopped, sales by category, products shoppers asked for, mismatches by checker, why payments
// failed, refunds and chargebacks, star ranges and ratings, tickets by category and per-branch
// response times, and the canvas's "What stands out" notes.
import { Feedback, PHONE, SelectField, SkeletonTable, Tabs, useMedia } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  DEFAULT_PERIOD,
  PERIODS,
  periodRange,
  previousRange,
  rangeLabel,
  reportQuery,
  REPORTS,
  type Period,
  type ReportTab,
} from '../../features/analytics/analytics.ts';
import { LossSection } from '../../features/analytics/Loss.tsx';
import { Breakdowns, Notes } from '../../features/analytics/Breakdowns.tsx';
import { ReportPanel } from '../../features/analytics/Report.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useFlash } from '../../features/shell/flash.ts';
import { en } from '../../i18n/en.ts';
import { useStaff } from '../../session.ts';

const a = en.analytics;

interface Search {
  /** The period ("period" is taken by Receipts' own values in the router's search types). */
  span?: Period;
  weekStart?: string;
}

function Analytics() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const { report } = Route.useParams();
  const tab = report as ReportTab;
  const search = Route.useSearch();
  const period = search.span ?? DEFAULT_PERIOD;
  const [now] = useState(() => new Date());
  const range = periodRange(period, now);
  const before = previousRange(period, range);
  const current = useQuery(reportQuery(tab, range, scope.branchId));
  const previous = useQuery(reportQuery(tab, before, scope.branchId));
  const [done, setDone] = useFlash();
  const phone = useMedia(PHONE);

  if (staff === null) return null;
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;
  const pilot = staff.plan === 'pilot';
  const go = (next: ReportTab, nextSearch: Search) => {
    void navigate({
      to: '/analytics/$report',
      params: { report: next },
      search: nextSearch,
      replace: true,
    });
  };
  const keep = (extra: Search = {}): Search => ({
    ...(search.span === undefined ? {} : { span: search.span }),
    ...extra,
  });

  const body = () => {
    if (current.isError)
      return (
        <ErrorScreen
          error={current.error}
          onRetry={() => void current.refetch()}
          onHome={() => void navigate({ to: '/live' })}
        />
      );
    if (current.data === undefined) return <SkeletonTable label={a.loading} rows={6} />;
    return (
      <ReportPanel
        tab={tab}
        period={period}
        range={range}
        report={current.data}
        previous={previous.data}
        notes={<Notes report={current.data} />}
        breakdowns={<Breakdowns tab={tab} report={current.data} now={now} />}
        {...(tab === 'exit' && pilot
          ? {
              loss: (
                <LossSection
                  weekStart={search.weekStart}
                  onWeek={(weekStart) => {
                    go('exit', keep(weekStart === undefined ? {} : { weekStart }));
                  }}
                  mayCount={(branchId) =>
                    staff.role === 'head_office_admin' || staff.branchIds.includes(branchId)
                  }
                  onDone={setDone}
                />
              ),
            }
          : {})}
      />
    );
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{a.title}</h1>
          <span className="t-d-body text-secondary">
            {a.sub(where, a.periodLower[period], rangeLabel(range.from, range.to))}
          </span>
        </div>
        <SelectField
          label={a.periodLabel}
          className="w-[200px]"
          value={period}
          onChange={(e) => {
            const next = e.target.value as Period;
            go(tab, {
              ...(next === DEFAULT_PERIOD ? {} : { span: next }),
              ...(search.weekStart === undefined ? {} : { weekStart: search.weekStart }),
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
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      <Tabs
        label={a.tabsLabel}
        items={REPORTS.map((r) => ({ value: r, label: a.tabs[r] }))}
        value={tab}
        onValueChange={(next) => {
          go(next as ReportTab, keep());
        }}
      >
        <div className="flex flex-col gap-4">
          {body()}
          <span className="t-d-caption text-muted">{phone ? a.footnotePhone : a.footnote}</span>
        </div>
      </Tabs>
    </main>
  );
}

const isWeek = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const Route = createFileRoute('/_app/analytics/$report')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(PERIODS.includes(s.span as Period) && s.span !== DEFAULT_PERIOD
      ? { span: s.span as Period }
      : {}),
    ...(isWeek(s.weekStart) ? { weekStart: s.weekStart } : {}),
  }),
  beforeLoad: ({ params, search }) => {
    // The Monday loss email links to /analytics/loss?weekStart=… (reports/service.ts).
    if (params.report === 'loss')
      throw redirect({
        to: '/analytics/$report',
        params: { report: 'exit' },
        search,
        replace: true,
      });
    if (!(REPORTS as readonly string[]).includes(params.report))
      throw redirect({ to: '/analytics/$report', params: { report: 'traffic' }, replace: true });
  },
  component: Analytics,
});
