// Live view (Store-B02, SD-Live, SD-01, SD-03, SD-04): exceptions first, then today's numbers,
// for the branch in the top bar or, for head office, all branches together. Updates within 5 s
// from the stream (polling while it is down). Switch off / back on for one branch at a time.
// The first visit shows the dashboard tour (SD-Tour); "Take the tour again" opens it here.
//
// Not shown yet, for want of contract fields (progress log, F5 gaps): who is in store now and
// the activity feed (no shopper list or event details), the per-branch table for head office, and
// whether a branch is off when the page opens.
import { Button, Feedback } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { Kpis } from '../../features/live/Kpis.tsx';
import { liveQuery, useLiveUpdates } from '../../features/live/live.ts';
import { NeedsAction } from '../../features/live/NeedsAction.tsx';
import { SwitchOffDialog, SwitchOnDialog, useKnownStatus } from '../../features/live/switch.tsx';
import { DashboardTour } from '../../features/tour/DashboardTour.tsx';
import { en } from '../../i18n/en.ts';
import { watDay, watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

/** The clock in the subtitle and the ages in Needs action, once a minute. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(new Date());
    }, 30_000);
    return () => {
      clearInterval(t);
    };
  }, []);
  return now;
}

function Live() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const { tour } = Route.useSearch();
  const now = useMinute();
  const live = useQuery(liveQuery(scope.branchId));
  const known = useKnownStatus(scope.branchId);
  const [dialog, setDialog] = useState<'off' | 'on' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const channel =
    scope.branchId !== null
      ? `branch:${scope.branchId}`
      : staff?.organisationId === null || staff === null
        ? null
        : `org:${staff.organisationId}`;
  useLiveUpdates(channel);
  useEffect(() => {
    if (done === null) return;
    const t = setTimeout(() => {
      setDone(null);
    }, 5_000);
    return () => {
      clearTimeout(t);
    };
  }, [done]);

  if (staff === null) return null;
  const maySwitch = staff.permissions.includes('branch.switch');
  // One branch at a time: head office chooses a branch in the top bar first.
  const switchId = maySwitch ? scope.branchId : null;
  const off = known?.skipaStatus === 'off';
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{en.live.title}</h1>
          <span className="t-d-body text-secondary">
            {en.live.sub(where, watDay(now), watTime(now))}
          </span>
        </div>
        {maySwitch && switchId === null && (
          <span data-tour="switch" className="t-d-caption max-w-[320px] text-muted">
            {en.live.chooseBranch}
          </span>
        )}
        {switchId !== null && (
          <div data-tour="switch" className="flex flex-wrap items-center gap-2">
            {off ? (
              <Button
                size="sm"
                icon="power"
                label={en.live.switchOn}
                onClick={() => {
                  setDialog('on');
                }}
              />
            ) : (
              <Button
                variant="secondary"
                size="sm"
                icon="power"
                label={en.live.switchOff}
                onClick={() => {
                  setDialog('off');
                }}
              />
            )}
          </div>
        )}
      </div>

      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      {off && (
        <Feedback
          kind="banner"
          tone="warning"
          title={
            known.off === undefined
              ? en.live.offBannerNow(scope.name)
              : en.live.offBanner(scope.name, watTime(known.off.at))
          }
          body={
            known.off === undefined
              ? en.live.offBodyShort
              : en.live.offBody(known.off.by, known.off.reason)
          }
        />
      )}

      {live.isError ? (
        <ErrorScreen
          error={live.error}
          onRetry={() => void live.refetch()}
          onHome={() => void live.refetch()}
        />
      ) : (
        <>
          <NeedsAction alerts={live.data?.needsAction ?? []} now={now} />
          <Kpis live={live.data} />
        </>
      )}

      {switchId !== null && (
        <>
          <SwitchOffDialog
            open={dialog === 'off'}
            onOpenChange={(open) => {
              setDialog(open ? 'off' : null);
            }}
            branchId={switchId}
            branchName={scope.name}
            who={staff.name}
            inStore={live.data?.shoppersInStore ?? 0}
            confirming={live.data?.paymentsConfirming ?? 0}
            onDone={() => {
              setDone(en.switching.doneOff(scope.name));
            }}
          />
          <SwitchOnDialog
            open={dialog === 'on'}
            onOpenChange={(open) => {
              setDialog(open ? 'on' : null);
            }}
            branchId={switchId}
            branchName={scope.name}
            who={staff.name}
            onDone={() => {
              setDone(en.switching.doneOn(scope.name));
            }}
          />
        </>
      )}

      <DashboardTour
        // A replay starts a fresh tour; finishing it clears ?tour=again.
        key={tour === 'again' ? 'again' : 'first'}
        staffId={staff.id}
        firstName={staff.name.split(' ')[0] ?? staff.name}
        where={where}
        ready={live.isSuccess}
        replay={tour === 'again'}
        onFinished={() => {
          if (tour === 'again') void navigate({ to: '/live', search: {}, replace: true });
        }}
      />
    </main>
  );
}

export const Route = createFileRoute('/_app/live')({
  validateSearch: (search: Record<string, unknown>): { tour?: 'again' } =>
    search.tour === 'again' ? { tour: 'again' } : {},
  component: Live,
});
