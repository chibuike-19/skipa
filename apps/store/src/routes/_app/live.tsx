// Live view (Store-B02, SD-Live, SD-01, SD-03, SD-04): exceptions first, then today's numbers,
// for the branch in the top bar or, for head office, all branches together. Updates within 5 s
// from the stream (polling while it is down). Switch off / back on for one branch at a time.
// The first visit shows the dashboard tour (SD-Tour); "Take the tour again" opens it here.
// Below the numbers: who is in the store now (one branch) or a row per branch (All branches), and
// today's activity beside them on wide screens. Whether a branch is off, since when, by whom and
// why comes from the snapshot's branch rows.
import { Button, Feedback } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { useFlash } from '../../features/shell/flash.ts';
import { Kpis } from '../../features/live/Kpis.tsx';
import { ActivityFeed } from '../../features/live/ActivityFeed.tsx';
import {
  activityQuery,
  liveQuery,
  shoppersNowQuery,
  storeChannel,
  useLiveUpdates,
} from '../../features/live/live.ts';
import { BranchesToday, ShoppersNow } from '../../features/live/LiveTables.tsx';
import { NeedsAction } from '../../features/live/NeedsAction.tsx';
import {
  branchStatus,
  SwitchOffDialog,
  SwitchOnDialog,
  useKnownStatus,
} from '../../features/live/switch.tsx';
import { DashboardTour } from '../../features/tour/DashboardTour.tsx';
import { isViewingAs } from '../../features/viewas/viewAs.ts';
import { en } from '../../i18n/en.ts';
import { watDay, watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

function Live() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const { tour } = Route.useSearch();
  const now = useMinute();
  const live = useQuery(liveQuery(scope.branchId));
  const shoppers = useQuery({
    ...shoppersNowQuery(scope.branchId),
    enabled: scope.branchId !== null,
  });
  const activity = useQuery(activityQuery(scope.branchId));
  const known = useKnownStatus(scope.branchId);
  const [dialog, setDialog] = useState<'off' | 'on' | null>(null);
  const [done, setDone] = useFlash();
  useLiveUpdates(storeChannel(scope.branchId, staff?.organisationId));

  // The snapshot's row says whether Skipa is off here; a switch made in this tab counts until the
  // snapshot agrees with it.
  const row = live.data?.branches?.find((b) => b.id === scope.branchId);
  const off = (known?.skipaStatus ?? row?.skipaStatus) === 'off';
  const offInfo =
    known?.off ??
    (typeof row?.switchedOffAt === 'string'
      ? {
          at: row.switchedOffAt,
          by: row.switchedOffByName ?? '',
          reason: row.switchedOffReason ?? '',
        }
      : undefined);
  const agreed = row !== undefined && known !== undefined && row.skipaStatus === known.skipaStatus;
  useEffect(() => {
    if (agreed && scope.branchId !== null && !live.isFetching) branchStatus.forget(scope.branchId);
  }, [agreed, scope.branchId, live.isFetching]);

  if (staff === null) return null;
  const maySwitch = staff.permissions.includes('branch.switch');
  // One branch at a time: head office chooses a branch in the top bar first.
  const switchId = maySwitch ? scope.branchId : null;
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
            offInfo === undefined
              ? en.live.offBannerNow(scope.name)
              : en.live.offBanner(scope.name, watTime(offInfo.at))
          }
          body={
            offInfo === undefined || offInfo.by === ''
              ? en.live.offBodyShort
              : en.live.offBody(offInfo.by, offInfo.reason)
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
          <NeedsAction
            alerts={live.data?.needsAction ?? []}
            now={now}
            showBranch={scope.branchId === null}
          />
          <Kpis live={live.data} now={now} />
          <div className="flex min-w-0 gap-6">
            <div className="flex min-w-0 flex-1 flex-col">
              {scope.branchId === null ? (
                <BranchesToday branches={live.data?.branches ?? []} />
              ) : (
                <ShoppersNow
                  shoppers={shoppers.data?.data ?? []}
                  total={shoppers.data?.total ?? 0}
                  off={off}
                  now={now}
                />
              )}
            </div>
            {/* The feed sits beside the table on wide screens only (canvas: none under 1200). */}
            <div className="hidden xl:block">
              <ActivityFeed
                items={activity.data?.data ?? []}
                allBranches={scope.branchId === null}
                now={now}
              />
            </div>
          </div>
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

      {!isViewingAs() && (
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
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/live')({
  validateSearch: (search: Record<string, unknown>): { tour?: 'again' } =>
    search.tour === 'again' ? { tour: 'again' } : {},
  component: Live,
});
