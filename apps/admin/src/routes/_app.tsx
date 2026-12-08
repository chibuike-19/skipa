// Signed-in area: every route under `_app` needs a super admin session that has passed the second
// step when one is asked (SA-01, D-23). Without one the guard sends the user to /sign-in and brings
// them back afterwards.
//
// The frame is DashNav (canvas C-Dashboard, SA boards): the admin sidebar (compact under 1200 px)
// and the top bar with every store in view, the alerts bell and the name menu. Every screen sends
// `dashboard_viewed` (AD §9.1).
import { unwrap } from '@skipa/api-client';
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
import { useEffect, useSyncExternalStore } from 'react';

import { track } from '../analytics.ts';
import { platformState } from '../features/overview/emergency.tsx';
import { accessGrants } from '../features/shoppers/grants.ts';
import { api } from '../api.ts';
import { en } from '../i18n/en.ts';
import { NAV } from '../nav.ts';
import {
  sessionQuery,
  signInStateQuery,
  useSignInState,
  useSignOut,
  useStaff,
  type StaffMe,
} from '../session.ts';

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

/** The tablet layout: the sidebar shows icons only. */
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

/** Open platform alerts (14.4): the bell, and the count on Overview in the sidebar. */
export const openAlertsQuery = {
  queryKey: ['admin', 'alerts', 'open'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/alerts', { params: { query: { status: 'open' } } })),
  refetchInterval: 30_000,
};

function Frame({ staff }: { staff: StaffMe }) {
  const signOut = useSignOut();
  const navigate = useNavigate();
  const narrow = useNarrow();
  const section = `/${useLocation({ select: (l) => l.pathname }).split('/')[1] ?? ''}`;
  const alerts = useQuery(openAlertsQuery);
  const alertCount = alerts.data?.data.length ?? 0;

  useEffect(() => {
    const screen = section === '/' ? 'overview' : section.slice(1);
    track('dashboard_viewed', { screen, role: staff.role }, { screen });
  }, [section, staff.role]);

  const items = NAV.map((item) =>
    item.href === '/' && alertCount > 0 ? { ...item, count: alertCount, urgent: true } : item,
  );

  return (
    <div className="flex min-h-dvh">
      <Sidebar
        label={en.nav.label}
        product={en.nav.product}
        items={items}
        currentHref={section}
        compact={narrow}
        renderLink={routerLink}
        // The nav is h-full by default; a page shorter than the window still gets a full-height nav.
        className="sticky top-0 h-dvh! shrink-0 overflow-y-auto"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          className="sticky top-0 z-10"
          branch={{ name: en.topBar.scope, label: en.topBar.scopeLabel }}
          alerts={{
            count: alertCount,
            label: en.topBar.alerts(alertCount),
            onOpen: () => {
              void navigate({ to: '/$', params: { _splat: 'alerts' } });
            },
          }}
          user={{
            name: staff.name,
            role: en.roles[staff.role],
            menuHint: en.topBar.menuHint,
            menu: [
              {
                label: en.topBar.signOut,
                glyph: 'power',
                onSelect: () => {
                  platformState.clear();
                  accessGrants.clear();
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
  const { secondStep } = useSignInState();
  const router = useRouter();
  // Session ended (sign-out, or AUTH-001 from any call) or the second step is still to come
  // (AUTH-009): re-run the guard, which redirects to sign-in once with `next` set to this page.
  useEffect(() => {
    if (staff === null || secondStep) void router.invalidate();
  }, [staff, secondStep, router]);
  if (staff === null || secondStep) return null;
  return <Frame key={staff.id} staff={staff} />;
}

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const staff = await context.queryClient.query(sessionQuery);
    const pending = context.queryClient.getQueryData(signInStateQuery.queryKey)?.secondStep;
    if (staff === null || pending === true)
      throw redirect({ to: '/sign-in', search: { next: location.href } });
    return { staff };
  },
  component: AppLayout,
});
