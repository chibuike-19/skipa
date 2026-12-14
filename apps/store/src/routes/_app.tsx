// Signed-in area: every route under `_app` needs a staff session (brief §4, RB-01). Without one
// the guard sends the user to /sign-in and brings them back afterwards.
//
// The frame is DashNav (canvas C-Dashboard): the sidebar (compact under 1200 px, a menu on phones, as on the tablet
// boards) and the top bar with the branch menu, alerts and the name menu. Every screen sends
// `dashboard_viewed` (AD §9.1).
import { NavDrawer, PHONE, Sidebar, TopBar, useMedia, type RenderLink } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useLocation,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import { unwrap } from '@skipa/api-client';
import { useEffect, useState } from 'react';

import { track } from '../analytics.ts';
import { api } from '../api.ts';
import { liveQuery } from '../features/live/live.ts';
import { branchStatus } from '../features/live/switch.tsx';
import { ALL, BranchScopeProvider, useBranchScope } from '../features/shell/branch.tsx';
import { ViewAsBanner, ViewAsNotice } from '../features/viewas/Banner.tsx';
import { currentViewAs, endViewAs, viewAsEnded, type ViewAs } from '../features/viewas/viewAs.ts';
import { en } from '../i18n/en.ts';
import { NAV } from '../nav.ts';
import { sessionQuery, useSignOut, useStaff, type StaffMe } from '../session.ts';

/** Sidebar links go through the router (no full page loads). */
const routerLink: RenderLink = ({ href, children, ...rest }) =>
  href === '/' ? (
    <Link to="/" {...rest}>
      {children}
    </Link>
  ) : (
    <Link to="/$" params={{ _splat: href.slice(1) }} {...rest}>
      {children}
    </Link>
  );

/** The tablet layout: the sidebar shows icons only. */
const NARROW = '(max-width: 1199px)';

/**
 * Open alerts for the bell (AD-05), for the branch in the top bar (that branch's and the
 * store-wide ones) or all of the person's; "Needs action" on Live view lists them.
 */
export const openAlertsQuery = (branchId: string | null) => ({
  queryKey: ['store', 'alerts', 'open', branchId ?? 'all'] as const,
  queryFn: () =>
    unwrap(
      api.GET('/v1/store/alerts', {
        params: { query: { status: 'open', ...(branchId === null ? {} : { branchId }) } },
      }),
    ),
  refetchInterval: 30_000,
});

function Frame({ staff, view }: { staff: StaffMe; view: ViewAs | null }) {
  const signOut = useSignOut();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Leaving a store view: the token is dropped here (signing out is a write, refused in a view).
  const exitView = () => {
    endViewAs();
    queryClient.clear();
    void navigate({ to: '/view-as', replace: true });
  };
  const narrow = useMedia(NARROW);
  const phone = useMedia(PHONE);
  const [navOpen, setNavOpen] = useState(false);
  const scope = useBranchScope();
  const section = `/${useLocation({ select: (l) => l.pathname }).split('/')[1] ?? ''}`;
  const alerts = useQuery(openAlertsQuery(scope.branchId));
  // The top bar's chip: whether Skipa is on at the branch in view (none for all branches).
  const live = useQuery({
    ...liveQuery(scope.branchId),
    enabled: scope.branchId !== null,
    refetchInterval: 30_000,
  });
  const branchRow = live.data?.branches?.find((b) => b.id === scope.branchId);
  const branchLive =
    branchRow === undefined ? undefined : branchRow.skipaStatus === 'off' ? 'paused' : 'live';
  const alertCount = alerts.data?.data.length ?? 0;

  useEffect(() => {
    track(
      'dashboard_viewed',
      { screen: section.slice(1), role: staff.role },
      { screen: section.slice(1), branchId: scope.branchId },
    );
  }, [section, staff.role, scope.branchId]);

  const options = [
    ...(scope.canSeeAll
      ? [{ id: ALL, name: en.topBar.allBranches, detail: en.topBar.allBranchesDetail }]
      : []),
    ...scope.branches.map((b) => ({ id: b.id, name: b.name })),
  ];

  const menu =
    view !== null
      ? [{ label: en.viewAs.exit, glyph: 'power' as const, onSelect: exitView }]
      : [
          {
            label: en.topBar.notifications,
            glyph: 'settings' as const,
            onSelect: () => {
              void navigate({ to: '/settings', search: { tab: 'notifications' } });
            },
          },
          {
            label: en.tour.again,
            glyph: 'help' as const,
            onSelect: () => {
              void navigate({ to: '/live', search: { tour: 'again' } });
            },
          },
          {
            label: en.topBar.signOut,
            glyph: 'power' as const,
            onSelect: () => {
              branchStatus.clear();
              void signOut();
            },
          },
        ];

  const nav = {
    label: en.nav.label,
    product: en.nav.product(staff.organisationName ?? null),
    items: NAV,
    currentHref: section,
    renderLink: routerLink,
  };

  return (
    <div className="sk-dash flex min-h-dvh flex-col">
      {view !== null && <ViewAsBanner view={view} staff={staff} onExit={exitView} />}
      <div className="flex min-h-dvh">
        {phone ? (
          <NavDrawer open={navOpen} onOpenChange={setNavOpen} {...nav} />
        ) : (
          <Sidebar
            {...nav}
            compact={narrow}
            // The nav is h-full by default; a page shorter than the window still gets a full-height nav.
            className="sticky top-0 h-dvh! shrink-0 overflow-y-auto"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            className="sticky top-0 z-10"
            {...(phone
              ? {
                  nav: {
                    label: en.topBar.openMenu,
                    onOpen: () => {
                      setNavOpen(true);
                    },
                  },
                }
              : {})}
            branch={{
              name: scope.name,
              label: en.topBar.chooseBranch,
              options,
              selectedId: scope.branchId ?? ALL,
              onSelect: scope.select,
            }}
            {...(branchLive === undefined ? {} : { status: branchLive })}
            alerts={{
              count: alertCount,
              label: en.topBar.alerts(alertCount),
              onOpen: () => {
                void navigate({ to: '/live' });
              },
            }}
            user={{
              name: staff.name,
              role: view !== null ? en.viewAs.role : en.roles[staff.role],
              menuHint: en.topBar.menuHint,
              menu,
            }}
          />
          <Outlet />
        </div>
      </div>
      {view !== null && <ViewAsNotice />}
    </div>
  );
}

function AppLayout() {
  const staff = useStaff();
  const router = useRouter();
  // Session ended (sign-out, or AUTH-001 from any call): re-run the guard, which redirects to
  // sign-in once with `next` set to this page.
  useEffect(() => {
    if (staff === null) void router.invalidate();
  }, [staff, router]);
  if (staff === null) return null;
  return (
    // Keyed by person: a different sign-in starts from their own branch choice.
    <BranchScopeProvider key={staff.id} staff={staff} allLabel={en.topBar.allBranches}>
      <Frame staff={staff} view={currentViewAs()} />
    </BranchScopeProvider>
  );
}

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const staff = await context.queryClient.query(sessionQuery);
    if (staff === null) {
      // A store view that ended (an hour, or 30 minutes idle) says so; it never asks a Skipa
      // team member to sign in as store staff.
      if (currentViewAs() !== null || viewAsEnded()) {
        endViewAs();
        throw redirect({ to: '/view-as', replace: true });
      }
      throw redirect({ to: '/sign-in', search: { next: location.href } });
    }
    return { staff };
  },
  component: AppLayout,
});
