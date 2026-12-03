// Sidebar sections: DashNav sidebar-admin (canvas order, words and icons), plus the alert centre
// the brief adds (§6.4). Every href is a route; sections not built yet show a placeholder.
import type { SidebarItem } from '@skipa/ui';

import { en } from './i18n/en.ts';

export const HOME = '/';

export const NAV: SidebarItem[] = [
  { href: '/', label: en.nav.overview, glyph: 'home' },
  { href: '/stores', label: en.nav.stores, glyph: 'store' },
  { href: '/onboarding', label: en.nav.onboarding, glyph: 'flag' },
  { href: '/shoppers', label: en.nav.shoppers, glyph: 'user' },
  { href: '/transactions', label: en.nav.transactions, glyph: 'receipt' },
  { href: '/disputes', label: en.nav.disputes, glyph: 'refund' },
  { href: '/reconciliation', label: en.nav.reconciliation, glyph: 'check-circle' },
  { href: '/loss', label: en.nav.loss, glyph: 'exit' },
  { href: '/analytics', label: en.nav.analytics, glyph: 'chart' },
  { href: '/errors', label: en.nav.errors, glyph: 'alert' },
  { href: '/alerts', label: en.nav.alerts, glyph: 'live' },
  { href: '/support', label: en.nav.support, glyph: 'chat' },
  { href: '/branding', label: en.nav.branding, glyph: 'edit' },
  { href: '/loyalty', label: en.nav.loyalty, glyph: 'star' },
  { href: '/billing', label: en.nav.billing, glyph: 'card' },
  { href: '/config', label: en.nav.config, glyph: 'settings' },
  { href: '/users', label: en.nav.users, glyph: 'lock' },
  { href: '/audit', label: en.nav.audit, glyph: 'eye' },
];
