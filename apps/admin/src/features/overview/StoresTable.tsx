// Stores right now (SA-Overview): every store with its plan, branches, sales, POS sync and status.
// The canvas's per-store "In store", "Sales today", "Error rate" and "Branches live" need figures the
// store list doesn't send (progress log, gap 75); it shows branches and 30-day sales instead.
import { StatusChip, Table, type Status } from '@skipa/ui';
import { useNavigate } from '@tanstack/react-router';

import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import type { Organisation } from './overview.ts';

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

export function StoresTable({ stores }: { stores: Organisation[] }) {
  const navigate = useNavigate();
  const s = en.overview.stores;
  return (
    <section aria-labelledby="stores-title" className="flex flex-col gap-[10px]">
      <h2 id="stores-title" className="t-d-h3 m-0">
        {s.title}
      </h2>
      <Table
        caption={s.caption}
        rows={stores}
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
            cell: (o) => String(o.branches ?? 0),
          },
          {
            id: 'sales',
            header: s.sales,
            align: 'right',
            cell: (o) => <b>{o.sales30dKobo === undefined ? '—' : naira(o.sales30dKobo)}</b>,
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
