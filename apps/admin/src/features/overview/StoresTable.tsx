// Stores right now (SA-Overview): every store not ended, with its plan, then the overview's live
// figures for it (gap 75: branches live, shoppers in store, sales and error rate today), its POS
// sync from the store list, and its status.
import { StatusChip, Table, type Status } from '@skipa/ui';
import { useNavigate } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import type { Organisation, OverviewOrganisation } from './overview.ts';

const STATUS: Record<Organisation['status'], Status | null> = {
  pilot: 'pilot',
  live: 'live',
  onboarding: 'onboarding',
  paused: 'paused',
  ended: null,
};

const SYNC_TONE = {
  live: 'text-status-success-text',
  failing: 'text-status-error-text',
  testing: 'text-muted',
  none: 'text-muted',
} as const;

const pct = (bps: number) => (bps / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 });

export function StoresTable({
  stores,
  live,
  alertPct,
}: {
  stores: Organisation[];
  /** The overview's row per store; figures show "—" until it arrives. */
  live: OverviewOrganisation[] | undefined;
  alertPct: number;
}) {
  const navigate = useNavigate();
  const s = en.overview.stores;
  const row = (o: Organisation) => live?.find((x) => x.id === o.id);
  const shown = stores.filter((o) => o.status !== 'ended');
  return (
    <section aria-labelledby="stores-title" className="flex flex-col gap-[10px]">
      <h2 id="stores-title" className="t-d-h3 m-0">
        {s.title}
      </h2>
      <Table
        caption={s.caption}
        rows={shown}
        rowKey={(o) => o.id}
        rowTone={(o) => (o.syncHealth === 'failing' ? 'mismatch' : undefined)}
        onRowClick={(o) => {
          void navigate({ to: '/stores/$organisationId', params: { organisationId: o.id } });
        }}
        empty={<span className="t-d-body text-secondary">{s.empty}</span>}
        columns={[
          { id: 'name', header: s.store, cell: (o) => <b className="t-d-label">{o.name}</b> },
          {
            id: 'plan',
            header: s.plan,
            cell: (o) => (o.plan === 'pilot' ? s.pilot : s.paid(pct(o.platformFeeBps))),
          },
          {
            id: 'branches',
            header: s.branches,
            align: 'right',
            cell: (o) => {
              const r = row(o);
              return r === undefined
                ? '—'
                : `${String(r.branchesLive)} of ${String(o.branches ?? r.branchesLive)}`;
            },
          },
          {
            id: 'in-store',
            header: s.inStore,
            align: 'right',
            cell: (o) => String(row(o)?.shoppersInStore ?? '—'),
          },
          {
            id: 'sales',
            header: s.sales,
            align: 'right',
            cell: (o) => {
              const r = row(o);
              return <b>{r === undefined ? '—' : naira(r.salesTodayKobo)}</b>;
            },
          },
          {
            id: 'errors',
            header: s.errors,
            align: 'right',
            cell: (o) => {
              const pct = row(o)?.errorRatePct ?? null;
              return pct === null ? (
                '—'
              ) : (
                <span className={pct > alertPct ? 'font-semibold text-status-error-text' : ''}>
                  {en.overview.kpi.errorsValue(pct)}
                </span>
              );
            },
          },
          {
            id: 'sync',
            header: s.sync,
            cell: (o) => {
              const k =
                o.syncHealth === 'live' || o.syncHealth === 'failing' || o.syncHealth === 'testing'
                  ? o.syncHealth
                  : 'none';
              return <span className={`font-semibold ${SYNC_TONE[k]}`}>{s.syncState[k]}</span>;
            },
          },
          {
            id: 'status',
            header: s.status,
            cell: (o) => {
              const chip = STATUS[o.status];
              return chip === null ? (
                <span className="t-d-caption text-muted">{en.overview.statusWord.ended}</span>
              ) : (
                <StatusChip status={chip} size="sm" />
              );
            },
          },
        ]}
      />
    </section>
  );
}
