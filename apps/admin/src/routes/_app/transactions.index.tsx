// Transactions (SA-Transactions list, PRD 11.1): every order across all stores, newest first, with
// its store, time, amount, channel, Paystack state (charged twice, chargeback), POS posting (failed
// with its tries, in the end-of-day file) and state. Search, period, store, state and channel go to
// the API; a row opens its trace (gaps 81–82).
//
// The list is receipts, so a payment still verifying isn't in it (the API lists paid orders only).
// "Export (logged)" comes with exports in a later part.
import { Button, SelectField, SkeletonTable, State, StatusChip, Table, TextField } from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { storesQuery } from '../../features/stores/stores.ts';
import {
  CHANNELS,
  ORDER_STATUSES,
  PERIODS,
  STATUS_CHIP,
  transactionsQuery,
  type Channel,
  type OrderStatus,
  type Period,
  type TransactionRow,
} from '../../features/transactions/transactions.ts';
import { en } from '../../i18n/en.ts';
import { naira, watDay, watTime } from '../../lib/format.ts';

const t = en.transactions;

function Paystack({ row }: { row: TransactionRow }) {
  if (row.paymentState === 'charged_twice')
    return <span className="font-semibold text-status-error-text">{t.paystack.charged_twice}</span>;
  if (row.status === 'disputed' || row.status.startsWith('chargeback'))
    return <span className="font-semibold text-status-warning-text">{t.paystack.disputed}</span>;
  return <span>{t.paystack.verified}</span>;
}

function Posting({ row }: { row: TransactionRow }) {
  const attempts = row.posAttempts ?? 1;
  switch (row.posPostingStatus) {
    case undefined:
    case 'none':
      return <span className="text-muted">{t.pos.none}</span>;
    case 'failed':
      return <span className="font-semibold text-status-error-text">{t.pos.failed(attempts)}</span>;
    case 'dead':
      return <span className="font-semibold text-status-error-text">{t.pos.dead(attempts)}</span>;
    case 'pending':
      return <span className="text-status-pending-text">{t.pos.pending}</span>;
    case 'posted':
      return <span>{t.pos.posted}</span>;
    case 'exported':
      return <span>{t.pos.exported}</span>;
    case 'confirmed':
      return <span>{t.pos.confirmed}</span>;
  }
}

/** "14:41" today, "Fri 21 Nov 14:02" before. */
function when(iso: string, now: Date): string {
  const at = new Date(iso);
  return watDay(at) === watDay(now) ? watTime(at) : `${watDay(at)} ${watTime(at)}`;
}

function Transactions() {
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const q = useDeferredValue(typed.trim());
  const [period, setPeriod] = useState<Period>('today');
  const [organisationId, setOrganisationId] = useState<string | null>(null);
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const stores = useQuery(storesQuery({ q: '', status: null }));
  const list = useInfiniteQuery(
    transactionsQuery({
      period,
      ...(q === '' ? {} : { q }),
      ...(organisationId === null ? {} : { organisationId }),
      ...(status === null ? {} : { status }),
      ...(channel === null ? {} : { channel }),
    }),
  );
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const filtered =
    q !== '' ||
    organisationId !== null ||
    status !== null ||
    channel !== null ||
    period !== 'today';
  const now = new Date();

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>

      <div className="sk-filters grid gap-3 md:grid-cols-[minmax(0,340px)_repeat(4,minmax(0,170px))]">
        <TextField
          kind="search"
          label={t.search}
          placeholder={t.searchPlaceholder}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
        <SelectField
          label={t.period}
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value as Period);
          }}
        >
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t.periods[p]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.store}
          value={organisationId ?? ''}
          onChange={(e) => {
            setOrganisationId(e.target.value === '' ? null : e.target.value);
          }}
        >
          <option value="">{t.allStores}</option>
          {(stores.data ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.state}
          value={status ?? ''}
          onChange={(e) => {
            setStatus(e.target.value === '' ? null : (e.target.value as OrderStatus));
          }}
        >
          <option value="">{t.allStates}</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t.states[s]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t.channel}
          value={channel ?? ''}
          onChange={(e) => {
            setChannel(e.target.value === '' ? null : (e.target.value as Channel));
          }}
        >
          <option value="">{t.allChannels}</option>
          {CHANNELS.map((c) => (
            <option key={c} value={c}>
              {t.channels[c]}
            </option>
          ))}
        </SelectField>
      </div>

      {list.isError ? (
        <ErrorScreen
          error={list.error}
          onRetry={() => void list.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : list.isPending ? (
        <SkeletonTable label={t.loading} rows={6} />
      ) : (
        <Table
          caption={t.caption}
          rows={rows}
          rowKey={(r) => r.id}
          minWidth={900}
          rowTone={(r) =>
            r.flagged === true ||
            r.paymentState === 'charged_twice' ||
            r.posPostingStatus === 'failed' ||
            r.posPostingStatus === 'dead'
              ? 'mismatch'
              : undefined
          }
          onRowClick={(r) => {
            if (r.orderId !== undefined)
              void navigate({ to: '/transactions/$orderId', params: { orderId: r.orderId } });
          }}
          footer={
            <div className="flex items-center justify-between gap-3">
              <span className="t-d-caption text-muted">{t.shown(rows.length)}</span>
              {list.hasNextPage && (
                <Button
                  variant="secondary"
                  size="sm"
                  label={t.more}
                  loading={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                />
              )}
            </div>
          }
          empty={
            filtered ? (
              <State
                art="receipt"
                title={t.noMatch}
                body={t.noMatchBody}
                action={{
                  label: t.clear,
                  variant: 'secondary',
                  onClick: () => {
                    setTyped('');
                    setPeriod('today');
                    setOrganisationId(null);
                    setStatus(null);
                    setChannel(null);
                  },
                }}
              />
            ) : (
              <State art="receipt" title={t.empty} body={t.emptyBody} />
            )
          }
          columns={[
            {
              id: 'receipt',
              header: t.columns.receipt,
              cell: (r) => (
                <span className="flex flex-col">
                  <span className="t-ref text-[13px]">{r.receiptNumber}</span>
                  {r.flagged === true && (
                    <span className="t-d-caption text-exit-mismatch-text">{t.flagged}</span>
                  )}
                </span>
              ),
            },
            {
              id: 'store',
              header: t.columns.store,
              cell: (r) => (
                <span className="flex flex-col">
                  <span>{r.storeName}</span>
                  <span className="t-d-caption text-muted">{r.branchName}</span>
                </span>
              ),
            },
            { id: 'time', header: t.columns.time, cell: (r) => when(r.issuedAt, now) },
            {
              id: 'amount',
              header: t.columns.amount,
              align: 'right',
              // The channel under the amount, to leave room for Paystack and the POS.
              cell: (r) => (
                <span className="flex flex-col items-end">
                  <b>{naira(r.totalKobo)}</b>
                  {r.channel !== undefined && (
                    <span className="t-d-caption text-muted">
                      {t.channels[r.channel] ?? r.channel}
                    </span>
                  )}
                </span>
              ),
            },
            { id: 'paystack', header: t.columns.paystack, cell: (r) => <Paystack row={r} /> },
            { id: 'pos', header: t.columns.pos, cell: (r) => <Posting row={r} /> },
            {
              id: 'state',
              header: t.columns.state,
              cell: (r) => <StatusChip status={STATUS_CHIP[r.status]} size="sm" />,
            },
          ]}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/transactions/')({ component: Transactions });
