// Billing (SA-Billing, 11.1, SA-08, D-24): the frame for the monthly fee, the chargeback reserve
// (AD-09) and what stores owe (8.4), each its own address. The API's low-reserve alert links to
// /billing/chargeback-reserve and its fee-mismatch alert to /billing?month=.
import { NavTabs } from '@skipa/ui';
import { createFileRoute, Outlet, useLocation } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';

const t = en.billing;

const TABS = [
  { value: 'fee', href: '/billing', label: t.tabs.fee },
  { value: 'reserve', href: '/billing/chargeback-reserve', label: t.tabs.reserve },
  { value: 'receivables', href: '/billing/receivables', label: t.tabs.receivables },
];

function Billing() {
  const { pathname } = useLocation();
  const current = TABS.find((x) => x.href !== '/billing' && pathname.startsWith(x.href))?.href;
  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>
      <NavTabs
        label={t.tabsLabel}
        items={TABS}
        currentHref={current ?? '/billing'}
        renderLink={kpiLink}
      />
      <Outlet />
    </main>
  );
}

export const Route = createFileRoute('/_app/billing')({ component: Billing });
