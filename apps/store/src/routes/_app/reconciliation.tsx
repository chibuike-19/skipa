// Reconciliation (Store-B08, SD-Recon, PO-05–09, 12.3, 12.4): every order must match three records,
// our receipt, the POS sale and the Paystack settlement. Three tabs: the daily match (the branch in
// view; head office also sees the store's payouts), the items that don't match, and one day's
// payout report beside the Skipa till's shift close, with the POS connection and files. Managers
// and head office read and retry POS postings; head office marks items resolved, with a reason.
// The figures include the share of orders matched first time over 30 days and, for head office,
// the month's Skipa fees; each unmatched item says its branch and day; the payout says when and to
// which bank it was paid. Export offers the reconciliation file.
//
// Not shown: the time the bank credited the payout (Paystack doesn't give it).
import { Feedback, Tabs } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { daysQuery } from '../../features/recon/recon.ts';
import { DailyTab, PayoutTab, UnmatchedTab } from '../../features/recon/ReconTabs.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useFlash } from '../../features/shell/flash.ts';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { en } from '../../i18n/en.ts';
import { useStaff } from '../../session.ts';

const t = en.recon;

type Tab = 'daily' | 'unmatched' | 'payout';
const TABS: readonly Tab[] = ['daily', 'unmatched', 'payout'];

interface Search {
  tab?: Tab;
  date?: string;
}

function Reconciliation() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const tab = search.tab ?? 'daily';
  const days = useQuery(daysQuery(scope.branchId));
  const [done, setDone] = useFlash();

  if (staff === null) return null;
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;
  const go = (next: Search) => {
    void navigate({ to: '/reconciliation', search: next, replace: true });
  };
  const list = days.data ?? [];
  const open = list.reduce((n, d) => n + d.unmatched, 0);
  // Yesterday's report by default: today's day isn't checked until 02:00.
  const payoutDate = search.date ?? list[1]?.date ?? list[0]?.date;

  const panel = () => {
    switch (tab) {
      case 'daily':
        return (
          <DailyTab
            branchId={scope.branchId}
            headOffice={staff.role === 'head_office_admin'}
            pilot={staff.plan === 'pilot'}
            onInvestigate={(date) => {
              go({ tab: 'unmatched', date });
            }}
            onReport={(date) => {
              go({ tab: 'payout', date });
            }}
          />
        );
      case 'unmatched':
        return (
          <UnmatchedTab
            date={search.date}
            days={list}
            mayResolve={staff.permissions.includes('recon.resolve')}
            onDate={(date) => {
              go({ tab: 'unmatched', ...(date === undefined ? {} : { date }) });
            }}
            onDone={setDone}
          />
        );
      case 'payout':
        return payoutDate === undefined ? null : (
          <PayoutTab
            date={payoutDate}
            days={list}
            branches={scope.branches}
            branchId={scope.branchId}
            onDate={(date) => {
              go({ tab: 'payout', date });
            }}
            onDone={setDone}
          />
        );
    }
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">{t.sub(where)}</span>
        </div>
        <ExportButton datasets={['reconciliation']} period="month" />
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      <Tabs
        label={t.tabsLabel}
        items={TABS.map((x) => ({
          value: x,
          label: t.tabs[x],
          ...(x === 'unmatched' && days.isSuccess ? { count: open } : {}),
        }))}
        value={tab}
        onValueChange={(next) => {
          go(next === 'daily' ? {} : { tab: next as Tab });
        }}
      >
        <div className="flex flex-col gap-4">{panel()}</div>
      </Tabs>
    </main>
  );
}

export const Route = createFileRoute('/_app/reconciliation')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(TABS.includes(s.tab as Tab) && s.tab !== 'daily' ? { tab: s.tab as Tab } : {}),
    ...(typeof s.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? { date: s.date } : {}),
  }),
  component: Reconciliation,
});
