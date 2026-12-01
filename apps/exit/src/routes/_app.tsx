// Signed-in area: every route under `_app` needs an exit checker's session (brief §4, RB-01).
// Without one the guard sends the checker to /sign-in and brings them back afterwards; when the
// server ended the session (12 hours, RB-06) sign-in says so. The heartbeat runs while signed in,
// and while checks are paused (Exit-F04) the no-connection screen covers the page: the page stays
// mounted underneath, so ticks and typed weights are still there when the connection returns.
import { createFileRoute, Outlet, redirect, useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

import { takeSignInNotice } from '../api.ts';
import { useConnection, useConnectionMonitor } from '../features/connection/connection.ts';
import '../features/connection/heartbeat.ts';
import { NoConnection } from '../features/connection/NoConnection.tsx';
import { checkStore } from '../features/check/store.ts';
import { ExitBar } from '../features/shell/ExitBar.tsx';
import { branchName, sessionQuery, useStaff } from '../session.ts';

function AppLayout() {
  const staff = useStaff();
  const router = useRouter();
  const conn = useConnection();
  useConnectionMonitor();
  // Session ended (sign-out, hand over, or AUTH-001 from any call): forget this shift's checks and
  // re-run the guard, which redirects to sign-in once with `next` set to this page.
  useEffect(() => {
    if (staff === null) {
      checkStore.clear();
      void router.invalidate();
    }
  }, [staff, router]);
  if (staff === null) return null;
  const paused = conn.state !== 'online';
  return (
    <>
      <ExitBar name={staff.name} branch={branchName(staff)} state={conn.state} />
      {paused && <NoConnection snapshot={conn} />}
      <div hidden={paused} className="flex min-h-0 flex-1 flex-col">
        <Outlet />
      </div>
    </>
  );
}

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const staff = await context.queryClient.query(sessionQuery);
    if (staff === null) {
      const notice = takeSignInNotice();
      // After a hand over the next checker starts at the scanner, not on the last one's page.
      throw redirect({
        to: '/sign-in',
        search:
          notice === 'handedOver'
            ? { notice }
            : { next: location.href, ...(notice === null ? {} : { notice }) },
      });
    }
    return { staff };
  },
  component: AppLayout,
});
