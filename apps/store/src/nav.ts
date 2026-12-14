// Sidebar sections in the canvas's order and glyphs (DashNav sidebar-store, brief §6.3). Every href
// is a route; sections not built yet show a placeholder.
import type { SidebarItem } from '@skipa/ui';

import { en } from './i18n/en.ts';
import { staging } from './i18n/staging.ts';

export const HOME = '/live';

export const NAV: SidebarItem[] = [
  { href: '/live', label: en.nav.live, glyph: 'live' },
  { href: '/receipts', label: en.nav.receipts, glyph: 'receipt' },
  { href: '/exit-checks', label: en.nav.exitChecks, glyph: 'exit' },
  { href: '/refunds', label: en.nav.refunds, glyph: 'refund' },
  { href: '/support', label: en.nav.support, glyph: 'chat' },
  { href: '/analytics', label: en.nav.analytics, glyph: 'chart' },
  { href: '/reconciliation', label: en.nav.reconciliation, glyph: 'check-circle' },
  { href: '/catalogue', label: en.nav.catalogue, glyph: 'tag' },
  { href: '/shoppers', label: en.nav.shoppers, glyph: 'star' },
  { href: '/faqs', label: en.nav.faqs, glyph: 'help' },
  { href: '/staff', label: en.nav.staff, glyph: 'user' },
  { href: '/branding', label: en.nav.branding, glyph: 'store' },
  { href: '/settings', label: en.nav.settings, glyph: 'settings' },
  { href: '/privacy', label: en.nav.privacy, glyph: 'lock' },
  // TEMPORARY, staging only (features/staging/TestProductsPage.tsx).
  ...(import.meta.env.VITE_STAGING_TOOLS === 'true'
    ? [{ href: '/test-products', label: staging.title, glyph: 'scan' } as const]
    : []),
];
