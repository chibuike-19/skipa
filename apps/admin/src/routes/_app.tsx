// Signed-in area: every route under `_app` needs a super admin session that has passed the second
// step when one is asked (SA-01, D-23). Without one the guard sends the user to /sign-in and brings
// them back afterwards.
//
// The frame is DashNav (canvas C-Dashboard, SA boards): the admin sidebar (compact under 1200 px, a menu on phones)
// and the top bar with every store in view, the alerts bell and the name menu. Every screen sends
// `dashboard_viewed` (AD §9.1).
import { unwrap } from '@skipa/api-client';
import { NavDrawer, PHONE, Sidebar, TopBar, useMedia, type RenderLink } from '@skipa/ui';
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
import { useEffect, useState } from 'react';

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

/** The tablet layout: the sidebar shows icons only. */
const NARROW = '(max-width: 1199px)';

/** Open platform alerts (14.4): the bell, and the count on Overview in the sidebar. */
export const openAlertsQuery = {
  queryKey: ['admin', 'alerts', 'open'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/alerts', { params: { query: { status: 'open' } } })),
  refetchInterval: 30_000,
};

function Frame({ staff }: { staff: StaffMe }) {
  const signOut = useSignOut();
  const navigate = useNavigate();
  const narrow = useMedia(NARROW);
  const phone = useMedia(PHONE);
  const [navOpen, setNavOpen] = useState(false);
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

  const nav = {
    label: en.nav.label,
    product: en.nav.product,
    items,
    currentHref: section,
    renderLink: routerLink,
  };

  return (
    <div className="sk-dash flex min-h-dvh">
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
