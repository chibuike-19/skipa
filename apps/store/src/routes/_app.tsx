// Signed-in area: every route under `_app` needs a staff session (brief §4, RB-01). Without one
// the guard sends the user to /sign-in and brings them back afterwards.
//
// The frame is DashNav (canvas C-Dashboard): the sidebar (compact under 1200 px, as on the tablet
// boards) and the top bar with the branch menu, alerts and the name menu. Every screen sends
// `dashboard_viewed` (AD §9.1).
import { Sidebar, TopBar, type RenderLink } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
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
import { useEffect, useSyncExternalStore } from 'react';

import { track } from '../analytics.ts';
import { api } from '../api.ts';
import { branchStatus } from '../features/live/switch.tsx';
import { ALL, BranchScopeProvider, useBranchScope } from '../features/shell/branch.tsx';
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

const NARROW = '(max-width: 1199px)';

/** The tablet layout (Store boards at 1024 × 768): the sidebar shows icons only. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof matchMedia === 'undefined') return () => undefined;
      const mq = matchMedia(NARROW);
      mq.addEventListener('change', onChange);
      return () => {
        mq.removeEventListener('change', onChange);
      };
    },
    () => typeof matchMedia !== 'undefined' && matchMedia(NARROW).matches,
    () => false,
  );
}

/** Open alerts for the bell (AD-05); "Needs action" on Live view lists them. */
export const openAlertsQuery = {
  queryKey: ['store', 'alerts', 'open'] as const,
  queryFn: () => unwrap(api.GET('/v1/store/alerts', { params: { query: { status: 'open' } } })),
  refetchInterval: 30_000,
};

function Frame({ staff }: { staff: StaffMe }) {
  const signOut = useSignOut();
  const navigate = useNavigate();
  const narrow = useNarrow();
  const scope = useBranchScope();
  const section = `/${useLocation({ select: (l) => l.pathname }).split('/')[1] ?? ''}`;
  const alerts = useQuery(openAlertsQuery);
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

  return (
    <div className="flex min-h-dvh">
      <Sidebar
        label={en.nav.label}
        product={en.nav.product(null)}
        items={NAV}
        currentHref={section}
        compact={narrow}
        renderLink={routerLink}
        className="sticky top-0 h-dvh shrink-0 overflow-y-auto"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          className="sticky top-0 z-10"
          branch={{
            name: scope.name,
            label: en.topBar.chooseBranch,
            options,
            selectedId: scope.branchId ?? ALL,
            onSelect: scope.select,
          }}
          alerts={{
            count: alertCount,
            label: en.topBar.alerts(alertCount),
            onOpen: () => {
              void navigate({ to: '/live' });
            },
          }}
          user={{
            name: staff.name,
            role: en.roles[staff.role],
            menuHint: en.topBar.menuHint,
            menu: [
              {
                label: en.topBar.notifications,
                glyph: 'settings',
                onSelect: () => {
                  void navigate({ to: '/$', params: { _splat: 'settings/notifications' } });
                },
              },
              {
                label: en.tour.again,
                glyph: 'help',
                onSelect: () => {
                  void navigate({ to: '/live', search: { tour: 'again' } });
                },
              },
              {
                label: en.topBar.signOut,
                glyph: 'power',
                onSelect: () => {
                  branchStatus.clear();
                  void signOut();
                },
              },
            ],
          }}
        />
        <Outlet />
      </div>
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
      <Frame staff={staff} />
    </BranchScopeProvider>
  );
}

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const staff = await context.queryClient.query(sessionQuery);
    if (staff === null) throw redirect({ to: '/sign-in', search: { next: location.href } });
    return { staff };
  },
  component: AppLayout,
});
