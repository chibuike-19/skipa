// Today at a glance (SD-Live KPI row): sales, shoppers in store, payments confirming and exit
// checks. Each tile links to its records and carries its metric definition (AN-08). Sales say how
// they compare with the same weekday last week up to this time ("12% more than last Saturday").
import { Kpi, type RenderLink } from '@skipa/ui';
import { Link } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import type { LiveSnapshot } from './live.ts';

const link: RenderLink = ({ href, children, ...rest }) => (
  <Link to="/$" params={{ _splat: href.slice(1) }} {...rest}>
    {children}
  </Link>
);

/** Whole-percent change from last week, or null when last week had nothing to compare with. */
export function changePct(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

const weekday = new Intl.DateTimeFormat('en-NG', { weekday: 'long', timeZone: 'Africa/Lagos' });

export function Kpis({ live, now }: { live: LiveSnapshot | undefined; now: Date }) {
  const k = en.live.kpi;
  const loading = live === undefined;
  const t = live?.today;
  const phones = live?.exitDevices ?? [];
  const online = phones.filter((d) => d.status === 'online').length;
  const common = { loading, loadingLabel: en.live.loading, renderLink: link };
  const salesPct = changePct(t?.salesKobo ?? 0, live?.sameDayLastWeek?.salesKobo ?? 0);
  return (
    <div data-tour="kpis" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <Kpi
        {...common}
        label={k.sales(t?.receipts ?? 0)}
        value={naira(t?.salesKobo ?? 0)}
        {...(salesPct === null
          ? {}
          : {
              delta: {
                text: k.vsLastWeek(salesPct, weekday.format(now)),
                glyph: 'chart' as const,
                tone:
                  salesPct < 0
                    ? ('bad' as const)
                    : salesPct > 0
                      ? ('good' as const)
                      : ('neutral' as const),
              },
            })}
        definition={k.salesDef}
        href="/receipts"
      />
      <Kpi
        {...common}
        label={k.shoppers}
        value={String(live?.shoppersInStore ?? 0)}
        delta={{ text: k.shoppersToday(t?.shoppers ?? 0), glyph: 'user', tone: 'neutral' }}
        definition={k.shoppersDef}
        href="/analytics/traffic"
      />
      <Kpi
        {...common}
        label={k.confirming}
        value={String(live?.paymentsConfirming ?? 0)}
        {...(live?.paymentsConfirming === 0
          ? { delta: { text: k.confirmingNone, glyph: 'check' as const, tone: 'neutral' as const } }
          : {})}
        definition={k.confirmingDef}
        href="/receipts"
      />
      <Kpi
        {...common}
        label={k.exits(t?.mismatches ?? 0)}
        value={String(t?.exitChecks ?? 0)}
        delta={{
          text: k.exitPhones(online, phones.length),
          glyph: online < phones.length ? 'alert' : 'exit',
          tone: online < phones.length ? 'bad' : 'neutral',
        }}
        definition={k.exitsDef}
        href="/exit-checks"
      />
    </div>
  );
}
