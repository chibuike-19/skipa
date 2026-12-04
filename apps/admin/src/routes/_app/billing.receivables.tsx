// Billing · Owed by stores (8.4, AD-09, brief §6.4's new panel): what each store owes Skipa for
// chargebacks it lost and bears, which Skipa's reserve covered, largest first.
//
// Not shown, for want of contract fields (progress log, gap 90): recording what a store paid back
// (there is no endpoint for a receivable payment) and the chargebacks behind each balance.
import { Kpi, SkeletonTable, State, Table } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';

import { ErrorScreen } from '../../errors.tsx';
import { receivablesQuery } from '../../features/money/money.ts';
import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';

const t = en.receivables;

function Receivables() {
  const navigate = useNavigate();
  const list = useQuery(receivablesQuery);
  if (list.isError)
    return (
      <ErrorScreen
        error={list.error}
        onRetry={() => void list.refetch()}
        onHome={() => void navigate({ to: '/' })}
      />
    );
  const rows = list.data ?? [];
  const total = rows.reduce((n, r) => n + r.balanceKobo, 0);

  return (
    <div className="flex flex-col gap-4 xl:gap-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
        <Kpi
          renderLink={kpiLink}
          loading={list.isPending}
          loadingLabel={t.loading}
          label={t.total}
          value={naira(total)}
          delta={{ text: t.totalDetail(rows.length), glyph: 'store', tone: 'neutral' }}
          definition={t.totalDef}
          href="/billing/receivables"
        />
      </div>
      {list.isPending ? (
        <SkeletonTable label={t.loading} rows={3} />
      ) : (
        <Table
          caption={t.caption}
          rows={rows}
          rowKey={(r) => r.organisationId}
          minWidth={600}
          empty={<State art="receipt" title={t.empty} body={t.emptyBody} />}
          columns={[
            {
              id: 'store',
              header: t.columns.store,
              cell: (r) => (
                <Link
                  to="/stores/$organisationId"
                  params={{ organisationId: r.organisationId }}
                  className="t-d-label text-primary underline-offset-2 hover:underline"
                >
                  {r.storeName ?? r.organisationId}
                </Link>
              ),
            },
            {
              id: 'owed',
              header: t.columns.owed,
              align: 'right',
              cell: (r) => <b>{naira(r.balanceKobo)}</b>,
            },
            {
              id: 'items',
              header: t.columns.items,
              align: 'right',
              cell: (r) => String(r.openItems ?? 0),
            },
          ]}
        />
      )}
    </div>
  );
}

export const Route = createFileRoute('/_app/billing/receivables')({ component: Receivables });
