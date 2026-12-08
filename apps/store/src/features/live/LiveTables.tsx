// Live view's tables (SD-Live): one branch shows who is in the store now (shopper by the store
// label, time in store, items, cart, shopping or paying); head office's All branches shows a row
// per branch (Skipa on or off, in store, sales today, mismatches, POS sync).
import { cx, StatusChip, Table, type TableColumn } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import { age, naira } from '../../lib/format.ts';
import type { LiveBranch, LiveShopper } from './live.ts';

const t = en.live;
/** Shoppers listed at once. */
export const SHOWN = 8;

export function ShoppersNow({
  shoppers,
  total,
  off,
  now,
}: {
  shoppers: LiveShopper[];
  total: number;
  /** Skipa is off here: only the shoppers still finishing (paying) matter. */
  off: boolean;
  now: Date;
}) {
  // The longest in store first, a screenful (canvas: 6); the heading gives the total.
  const rows = (off ? shoppers.filter((s) => s.state === 'paying') : shoppers).slice(0, SHOWN);
  const columns: TableColumn<LiveShopper>[] = [
    {
      id: 'shopper',
      header: t.col.shopper,
      cell: (s) => <span className="t-d-label">{s.shopperLabel}</span>,
    },
    { id: 'in', header: t.col.inStore, cell: (s) => age(s.startedAt, now) },
    { id: 'items', header: t.col.items, align: 'right', cell: (s) => String(s.itemCount) },
    {
      id: 'cart',
      header: t.col.cart,
      align: 'right',
      cell: (s) => <b>{naira(s.cartValueKobo)}</b>,
    },
    {
      id: 'now',
      header: t.col.now,
      cell: (s) =>
        s.state === 'paying' ? (
          <StatusChip status="pending" size="sm" label={t.state.paying} />
        ) : (
          <StatusChip status="scanning" size="sm" label={t.state.shopping} />
        ),
    },
  ];
  return (
    <section aria-labelledby="shoppers-now-title" className="flex min-w-0 flex-col gap-[10px]">
      <h2 id="shoppers-now-title" className="t-d-h3 m-0">
        {off ? t.finishingTitle(rows.length) : t.shoppersTitle(total)}
      </h2>
      <Table
        caption={t.shoppersCaption}
        columns={columns}
        rows={rows}
        rowKey={(s) => s.sessionId}
        minWidth={520}
        empty={<p className="t-d-body m-0 px-3 py-4 text-secondary">{t.shoppersEmpty}</p>}
      />
      {!off && total > rows.length && (
        <span className="t-d-caption text-muted">{t.shoppersMore(rows.length, total)}</span>
      )}
    </section>
  );
}

const SYNC_TONE: Record<LiveBranch['posSync'], string> = {
  ok: 'text-status-success-text',
  failing: 'text-status-error-text',
  not_connected: 'text-muted',
};

export function BranchesToday({ branches }: { branches: LiveBranch[] }) {
  const columns: TableColumn<LiveBranch>[] = [
    { id: 'branch', header: t.col.branch, cell: (b) => <b className="t-d-label">{b.name}</b> },
    {
      id: 'skipa',
      header: t.col.skipa,
      cell: (b) =>
        b.skipaStatus === 'off' ? (
          <StatusChip status="paused" size="sm" label={t.skipaOff} />
        ) : (
          <StatusChip status="live" size="sm" label={t.skipaOn} />
        ),
    },
    { id: 'in', header: t.col.inStore, align: 'right', cell: (b) => String(b.shoppersInStore) },
    { id: 'sales', header: t.col.sales, align: 'right', cell: (b) => <b>{naira(b.salesKobo)}</b> },
    {
      id: 'mismatches',
      header: t.col.mismatches,
      align: 'right',
      cell: (b) => (
        <span
          className={cx('font-semibold', b.mismatches >= 3 ? 'text-status-error-text' : undefined)}
        >
          {String(b.mismatches)}
        </span>
      ),
    },
    {
      id: 'sync',
      header: t.col.posSync,
      cell: (b) => (
        <span className={cx('font-semibold', SYNC_TONE[b.posSync])}>{t.posSync[b.posSync]}</span>
      ),
    },
  ];
  return (
    <section aria-labelledby="branches-today-title" className="flex min-w-0 flex-col gap-[10px]">
      <h2 id="branches-today-title" className="t-d-h3 m-0">
        {t.branchesTitle}
      </h2>
      <Table
        caption={t.branchesCaption}
        columns={columns}
        rows={branches}
        rowKey={(b) => b.id}
        minWidth={600}
      />
    </section>
  );
}
