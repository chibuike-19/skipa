// Skipa home's four tabs (D-10, SH-F10): Home, Stores, Support, Profile, in Skipa's brand.
import { unwrap } from '@skipa/api-client';
import { TabBar, type HomeTab, type RenderLink } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet, useLocation } from '@tanstack/react-router';

import { api } from '../api.ts';
import { en } from '../i18n/en.ts';

const TABS = {
  '/': 'home',
  '/stores': 'stores',
  '/support': 'support',
  '/profile': 'profile',
} as const;
type TabPath = keyof typeof TABS;

const tabLink: RenderLink = ({ href, children, ...rest }) => (
  <Link to={href as TabPath} {...rest}>
    {children}
  </Link>
);

export const ticketsQuery = {
  queryKey: ['account', 'tickets'] as const,
  queryFn: () => unwrap(api.GET('/v1/me/support/tickets')),
};

function Tabs() {
  const { pathname } = useLocation();
  const active: HomeTab = TABS[pathname as TabPath];
  // Support's badge: conversations with an unread store reply (guests' too, AD-10).
  const tickets = useQuery(ticketsQuery);
  const unread = tickets.data?.data.filter((t) => t.unreadForShopper === true).length ?? 0;
  return (
    <>
      <div className="flex flex-1 flex-col pb-[68px]">
        <Outlet />
      </div>
      <TabBar
        label={en.tabs.label}
        active={active}
        renderLink={tabLink}
        className="fixed right-0 bottom-0 left-0 z-30 mx-auto max-w-[480px]"
        items={[
          { id: 'home', href: '/', label: en.tabs.home },
          { id: 'stores', href: '/stores', label: en.tabs.stores },
          {
            id: 'support',
            href: '/support',
            label: en.tabs.support,
            badge: { count: unread, label: en.tabs.unread(unread) },
          },
          { id: 'profile', href: '/profile', label: en.tabs.profile },
        ]}
      />
    </>
  );
}

export const Route = createFileRoute('/_tabs')({ component: Tabs });
