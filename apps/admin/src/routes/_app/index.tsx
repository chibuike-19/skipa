// Overview (SA-Overview: SA-02, SA-05, SA-06): what needs action first, then the platform's numbers
// and every store, updating live. Super admins can switch Skipa off for every store from here;
// Skipa support reads only (AD §6.3, `admin.platform_switch`).
import { hasPermission } from '@skipa/domain/rbac';
import { Button, Feedback, SkeletonRows } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  SwitchOffDialog,
  SwitchOnDialog,
  usePlatformState,
} from '../../features/overview/emergency.tsx';
import { Figures } from '../../features/overview/Figures.tsx';
import { NeedsAction } from '../../features/overview/NeedsAction.tsx';
import {
  isLive,
  organisationsQuery,
  overviewQuery,
  useOverviewUpdates,
} from '../../features/overview/overview.ts';
import { StoresTable } from '../../features/overview/StoresTable.tsx';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { useMinute, watDay, watTime } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

function Overview() {
  const staff = useStaff();
  const now = useMinute();
  const live = useQuery(overviewQuery);
  const stores = useQuery(organisationsQuery);
  const platform = usePlatformState();
  const [dialog, setDialog] = useState<'off' | 'on' | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [message, show] = useFlash();
  useOverviewUpdates();
  useEffect(() => {
    if (flash !== null) show(flash);
  }, [flash, show]);

  const o = en.overview;
  const e = en.emergency;
  const canSwitch = staff !== null && hasPermission(staff.role, 'admin.platform_switch');
  // The API's switch state (gap 76), else what this tab switched.
  const server = live.data?.platform;
  const off = server === undefined ? platform?.on === false : !server.on;
  const since = server?.since ?? platform?.at ?? null;
  const why = server?.reason ?? platform?.reason ?? '';
  const failure = live.error ?? stores.error;

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{o.title}</h1>
          <span className="t-d-body text-secondary">{o.sub(watDay(now), watTime(now))}</span>
        </div>
        {canSwitch && !off && (
          <Button
            variant="secondary"
            size="sm"
            icon="power"
            label={e.open}
            onClick={() => {
              setDialog('off');
            }}
          />
        )}
      </div>

      {message !== null && <Feedback kind="toast" tone="success" title={message} />}

      {off && (
        <Feedback
          kind="banner"
          tone="error"
          title={e.banner(since === null ? '—' : watTime(since), why, server?.by ?? null)}
          body={e.bannerBody}
          {...(canSwitch
            ? {
                action: {
                  label: e.onOpen,
                  onClick: () => {
                    setDialog('on');
                  },
                },
              }
            : {})}
        />
      )}

      {failure !== null && live.data === undefined ? (
        <ErrorScreen
          error={failure}
          onRetry={() => {
            void live.refetch();
            void stores.refetch();
          }}
          onHome={() => {
            void live.refetch();
          }}
        />
      ) : (
        <>
          {live.data === undefined ? (
            <SkeletonRows rows={4} label={o.loading} />
          ) : (
            <NeedsAction alerts={live.data.needsAction} now={now} />
          )}
          <Figures live={live.data} stores={stores.data?.data} />
          {stores.data === undefined ? (
            <SkeletonRows rows={4} label={o.loading} />
          ) : (
            <StoresTable
              stores={stores.data.data}
              live={live.data?.organisations}
              alertPct={live.data?.errorRateAlertPct ?? 2}
            />
          )}
        </>
      )}

      {canSwitch && (
        <>
          <SwitchOffDialog
            open={dialog === 'off'}
            onOpenChange={(open) => {
              setDialog(open ? 'off' : null);
            }}
            liveStores={(stores.data?.data ?? []).filter(isLive).length}
            inStore={live.data?.shoppersInStore ?? 0}
            stores={(stores.data?.data ?? []).filter(isLive)}
            onDone={setFlash}
          />
          <SwitchOnDialog
            open={dialog === 'on'}
            onOpenChange={(open) => {
              setDialog(open ? 'on' : null);
            }}
            onDone={() => {
              setFlash(e.done.on);
            }}
          />
        </>
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/')({ component: Overview });
