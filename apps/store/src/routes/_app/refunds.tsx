// Refunds and disputes (Store-B05, SD-Refunds, AD-07, AD-08, PY-07–10): four tabs (brief §6.3):
// to decide, waiting for head office, to record, chargebacks. The store decides, pays the shopper
// back itself and records how; Skipa moves no money and reverses no fee. For the branch in the top
// bar or, for head office, all branches. Updates from the stream like Live view.
//
// Not shown, for want of contract fields (progress log, F5 gaps): the shopper's name and "what we
// found" (Paystack charges, the exit check) on each refund, the branch on a refund or chargeback,
// and when a refund was approved (so "to record" can't show how long it has waited).
import { Feedback, SkeletonTable, Tabs } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { storeChannel, useLiveUpdates } from '../../features/live/live.ts';
import { Chargebacks } from '../../features/refunds/Chargebacks.tsx';
import {
  ApproveDialog,
  DeclineDialog,
  RecordPaymentPanel,
} from '../../features/refunds/dialogs.tsx';
import {
  disputesQuery,
  oldestFirst,
  refundsQuery,
  type Refund,
} from '../../features/refunds/refunds.ts';
import { receiptOf, RefundTable, type RefundTab } from '../../features/refunds/RefundTable.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { useFlash } from '../../features/shell/flash.ts';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { en } from '../../i18n/en.ts';
import { useStaff } from '../../session.ts';

const r = en.refunds;

type Tab = RefundTab | 'chargebacks';
const TABS: readonly Tab[] = ['decide', 'head-office', 'record', 'chargebacks'];

type Open = { kind: 'approve' | 'decline' | 'record'; refund: Refund } | null;

const UPDATE_KEYS = [
  ['store', 'refunds'],
  ['store', 'disputes'],
] as const;

function Refunds() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const { tab = 'decide' } = Route.useSearch();
  const now = useMinute();
  const refunds = useQuery(refundsQuery(scope.branchId));
  const disputes = useQuery({ ...disputesQuery(), enabled: tab === 'chargebacks' });
  const [open, setOpen] = useState<Open>(null);
  const [done, setDone] = useFlash();
  useLiveUpdates(storeChannel(scope.branchId, staff?.organisationId), UPDATE_KEYS);

  if (staff === null) return null;
  const may = (p: string) => staff.permissions.includes(p);
  const mayHeadOffice = may('refunds.approve_head_office');
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;

  const all = [...(refunds.data ?? [])].sort(oldestFirst);
  const by = (status: Refund['status']) => all.filter((x) => x.status === status);
  const toDecide = by('requested');
  const headOffice = by('awaiting_head_office');
  const toRecord = by('approved');

  const decide = (refund: Refund) => ({
    label: r.approve,
    onClick: () => {
      setOpen({ kind: 'approve', refund });
    },
    ...(may('refunds.decline')
      ? {
          decline: () => {
            setOpen({ kind: 'decline', refund });
          },
        }
      : {}),
  });

  const label = {
    decide: r.tabs.decide,
    'head-office': r.tabs.headOffice,
    record: r.tabs.record,
    chargebacks: r.tabs.chargebacks,
  } satisfies Record<Tab, string>;
  const counts: Partial<Record<Tab, number>> = refunds.isSuccess
    ? {
        decide: toDecide.length,
        record: toRecord.length,
        ...(mayHeadOffice ? { 'head-office': headOffice.length } : {}),
      }
    : {};

  const close = () => {
    setOpen(null);
  };
  const finished = (message: (receipt: string) => string) => (refund: Refund) => {
    setOpen(null);
    setDone(message(receiptOf(refund)));
  };

  const panel = () => {
    if (tab === 'chargebacks') {
      if (disputes.isError)
        return (
          <ErrorScreen
            error={disputes.error}
            onRetry={() => void disputes.refetch()}
            onHome={() => void disputes.refetch()}
          />
        );
      return (
        <>
          <p className="t-d-body m-0 text-secondary">{r.chargebacks.intro}</p>
          {scope.branchId !== null && scope.branches.length > 1 && (
            <p className="t-d-caption m-0 text-muted">{r.chargebacks.allBranches}</p>
          )}
          {disputes.isPending ? (
            <SkeletonTable label={r.loading} rows={3} />
          ) : (
            <Chargebacks disputes={disputes.data} now={now} />
          )}
        </>
      );
    }
    if (refunds.isError)
      return (
        <ErrorScreen
          error={refunds.error}
          onRetry={() => void refunds.refetch()}
          onHome={() => void refunds.refetch()}
        />
      );
    const table = {
      decide: {
        intro: r.intro.decide,
        rows: toDecide,
        action: (x: Refund) => (may('refunds.approve') ? decide(x) : null),
      },
      'head-office': {
        intro: mayHeadOffice ? r.intro.headOfficeYours : r.intro.headOffice,
        rows: headOffice,
        action: (x: Refund) => (mayHeadOffice ? decide(x) : null),
      },
      record: {
        intro: r.intro.record,
        rows: toRecord,
        action: (x: Refund) =>
          may('refunds.record_payment')
            ? {
                label: r.record,
                onClick: () => {
                  setOpen({ kind: 'record', refund: x });
                },
              }
            : null,
      },
    }[tab];
    return (
      <>
        <p className="t-d-body m-0 text-secondary">{table.intro}</p>
        {refunds.isPending ? (
          <SkeletonTable label={r.loading} rows={4} />
        ) : (
          <RefundTable
            tab={tab}
            caption={r.caption(label[tab])}
            refunds={table.rows}
            now={now}
            action={table.action}
            {...(tab === 'head-office' && !mayHeadOffice
              ? { waitingFor: r.headOfficeDecides }
              : {})}
          />
        )}
      </>
    );
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{r.title}</h1>
          <span className="t-d-body text-secondary">{r.sub(where)}</span>
        </div>
        <ExportButton
          datasets={tab === 'chargebacks' ? ['disputes', 'refunds'] : ['refunds', 'disputes']}
        />
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      <Tabs
        label={r.tabsLabel}
        items={TABS.map((t) => ({
          value: t,
          label: label[t],
          ...(counts[t] === undefined ? {} : { count: counts[t] }),
        }))}
        value={tab}
        onValueChange={(next) => {
          void navigate({
            to: '/refunds',
            search: next === 'decide' ? {} : { tab: next as Tab },
            replace: true,
          });
        }}
      >
        <div className="flex flex-col gap-4">{panel()}</div>
      </Tabs>

      {open?.kind === 'approve' && (
        <ApproveDialog
          key={`approve-${open.refund.id}`}
          refund={open.refund}
          who={staff.name}
          now={now}
          onClose={close}
          onDone={finished(r.done.approved)}
          onDeclineInstead={() => {
            setOpen({ kind: 'decline', refund: open.refund });
          }}
        />
      )}
      {open?.kind === 'decline' && (
        <DeclineDialog
          key={`decline-${open.refund.id}`}
          refund={open.refund}
          who={staff.name}
          onClose={close}
          onDone={finished(r.done.declined)}
        />
      )}
      {open?.kind === 'record' && (
        <RecordPaymentPanel
          key={`record-${open.refund.id}`}
          refund={open.refund}
          who={staff.name}
          onClose={close}
          onDone={finished(r.done.recorded)}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/refunds')({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(search.tab as Tab) && search.tab !== 'decide' ? { tab: search.tab as Tab } : {},
  component: Refunds,
});
