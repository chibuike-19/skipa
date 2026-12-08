// The platform at a glance (SA-Overview tiles, SA-02). Each tile links to its records and carries its
// metric definition (AN-08). The error rate is the API's, against its alert line (gap 74).
import { Kpi, type RenderLink } from '@skipa/ui';
import { Link } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import { isLive, type LiveSnapshot, type Organisation } from './overview.ts';

const link: RenderLink = ({ href, children, ...rest }) => (
  <Link to="/$" params={{ _splat: href.slice(1) }} {...rest}>
    {children}
  </Link>
);

export function Figures({
  live,
  stores,
}: {
  live: LiveSnapshot | undefined;
  stores: Organisation[] | undefined;
}) {
  const k = en.overview.kpi;
  const common = { loadingLabel: en.overview.loading, renderLink: link };
  const t = live?.today;
  const liveStores = (stores ?? []).filter(isLive);
  const branches = liveStores.reduce((n, o) => n + (o.branches ?? 0), 0);
  const onboarding = (stores ?? []).filter((o) => o.status === 'onboarding').length;
  // POS: connections that are live or failing; testing ones are still being set up.
  const connected = (stores ?? []).filter(
    (o) => o.syncHealth === 'live' || o.syncHealth === 'failing',
  );
  const failing = connected.filter((o) => o.syncHealth === 'failing');
  const errorRate = live?.errorRatePct ?? null;
  const alertAt = live?.errorRateAlertPct ?? 2;
  const errorsHigh = errorRate !== null && errorRate > alertAt;

  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
      <Kpi
        {...common}
        loading={stores === undefined}
        label={k.stores}
        value={String(liveStores.length)}
        delta={{ text: k.storesDetail(branches, onboarding), glyph: 'store', tone: 'neutral' }}
        definition={k.storesDef}
        href="/stores"
      />
      <Kpi
        {...common}
        loading={live === undefined}
        label={k.shoppers}
        value={String(live?.shoppersInStore ?? 0)}
        delta={{ text: k.shoppersDetail(t?.shoppers ?? 0), glyph: 'user', tone: 'neutral' }}
        definition={k.shoppersDef}
        href="/analytics"
      />
      <Kpi
        {...common}
        loading={live === undefined}
        label={k.sales}
        value={naira(t?.salesKobo ?? 0)}
        delta={{ text: k.salesDetail(t?.receipts ?? 0), glyph: 'receipt', tone: 'neutral' }}
        definition={k.salesDef}
        href="/transactions"
      />
      <Kpi
        {...common}
        loading={live === undefined}
        label={k.confirming}
        value={String(live?.paymentsConfirming ?? 0)}
        delta={
          live?.paymentsConfirming === 0
            ? { text: k.confirmingNone, glyph: 'check', tone: 'neutral' }
            : { text: k.confirmingDetail, glyph: 'card', tone: 'neutral' }
        }
        definition={k.confirmingDef}
        href="/transactions"
      />
      <Kpi
        {...common}
        loading={live === undefined}
        label={k.errors}
        value={errorRate === null ? '—' : k.errorsValue(errorRate)}
        delta={
          errorRate === null
            ? { text: k.errorsNone, glyph: 'info', tone: 'neutral' }
            : {
                text: k.errorsDetail(alertAt),
                glyph: errorsHigh ? 'alert' : 'check',
                tone: errorsHigh ? 'bad' : 'neutral',
              }
        }
        alert={errorsHigh}
        definition={k.errorsDef}
        href="/errors"
      />
      <Kpi
        {...common}
        loading={stores === undefined}
        label={k.pos}
        value={
          connected.length === 0
            ? '—'
            : k.posValue(connected.length - failing.length, connected.length)
        }
        delta={
          connected.length === 0
            ? { text: k.posNone, glyph: 'refresh', tone: 'neutral' }
            : failing.length > 0
              ? {
                  text: k.posFailing(failing.map((o) => o.name).join(', ')),
                  glyph: 'alert',
                  tone: 'bad',
                }
              : { text: k.posAllGood, glyph: 'check', tone: 'good' }
        }
        alert={failing.length > 0}
        definition={k.posDef}
        href="/stores"
      />
    </div>
  );
}
