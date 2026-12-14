// Receipts (Store-B03, SD-Receipts list, SD-05, 10.1): every receipt for the branch in the top bar
// (head office: all branches), newest first, with new ones arriving within 5 seconds from the
// stream. Search, period, channel, status and amount are kept in the address so a view can be
// shared. One box searches receipt and order numbers, Paystack references, amounts and the last 4
// digits of a shopper's phone. Each row gives the shopper's store label and the exit result, and
// the heading counts every receipt the filters match (the first page's totals). A row opens the
// receipt.
import { parseNaira } from '@skipa/domain/money';
import {
  Button,
  SelectField,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  TextField,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { storeChannel, useLiveUpdates } from '../../features/live/live.ts';
import {
  CHANNELS,
  PERIODS,
  RECEIPT_STATUSES,
  receiptsQuery,
  STATUS_CHIP,
  type Period,
  type ReceiptRow,
  type ReceiptStatus,
} from '../../features/receipts/receipts.ts';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useMinute } from '../../features/shell/clock.ts';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { en } from '../../i18n/en.ts';
import { naira, watWhen } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const r = en.receipts;
const UPDATE_KEYS = [['store', 'receipts']] as const;

interface Search {
  q?: string;
  period?: Period;
  channel?: string;
  status?: ReceiptStatus;
  min?: string;
  max?: string;
}

function kobo(text: string | undefined): number | null | 'bad' {
  if (text === undefined || text.trim() === '') return null;
  try {
    return parseNaira(text);
  } catch {
    return 'bad';
  }
}

function ReceiptsPage() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const now = useMinute();
  const period = search.period ?? 'today';
  useLiveUpdates(storeChannel(scope.branchId, staff?.organisationId), UPDATE_KEYS);

  // Typing waits a moment before it searches; the address follows.
  const [typed, setTyped] = useState(search.q ?? '');
  // Built on the address as it is now, so two quick changes don't undo each other.
  const go = (next: Partial<Search>) => {
    void navigate({
      to: '/receipts',
      search: (prev: Search) => {
        const merged: Record<string, string | undefined> = { ...prev, ...next };
        return Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined));
      },
      replace: true,
    });
  };
  useEffect(() => {
    if (typed.trim() === (search.q ?? '')) return;
    const timer = setTimeout(() => {
      go({ q: typed.trim() === '' ? undefined : typed.trim() });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  });

  const [min, setMin] = useState(search.min ?? '');
  const [max, setMax] = useState(search.max ?? '');
  const minKobo = kobo(search.min);
  const maxKobo = kobo(search.max);

  const receipts = useInfiniteQuery(
    receiptsQuery({
      branchId: scope.branchId,
      period,
      ...(search.q === undefined ? {} : { q: search.q }),
      ...(search.channel === undefined ? {} : { channel: search.channel }),
      ...(search.status === undefined ? {} : { status: search.status }),
      ...(typeof minKobo === 'number' ? { minKobo } : {}),
      ...(typeof maxKobo === 'number' ? { maxKobo } : {}),
    }),
  );

  if (staff === null) return null;
  const rows = receipts.data?.pages.flatMap((p) => p.data) ?? [];
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;
  const all = scope.branchId === null;
  const open = (x: ReceiptRow) => {
    void navigate({ to: '/receipts/$receiptId', params: { receiptId: x.id } });
  };

  const columns: TableColumn<ReceiptRow>[] = [
    {
      id: 'receipt',
      header: r.columns.receipt,
      cell: (x) => (
        <span className="inline-flex items-center gap-2">
          <button
            type="button"
            aria-label={r.open(x.receiptNumber)}
            className="t-ref cursor-pointer border-0 bg-transparent p-0 text-[13px] text-link underline-offset-3 hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              open(x);
            }}
          >
            {x.receiptNumber}
          </button>
        </span>
      ),
    },
    {
      id: 'paid',
      header: r.columns.paid,
      cell: (x) => <span className="tabular-nums">{watWhen(x.issuedAt, now)}</span>,
    },
    ...(all
      ? [{ id: 'branch', header: r.columns.branch, cell: (x: ReceiptRow) => x.branchName }]
      : []),
    {
      id: 'shopper',
      header: r.columns.shopper,
      cell: (x) => x.shopperLabel ?? '—',
    },
    {
      id: 'channel',
      header: r.columns.channel,
      cell: (x) => (x.channel === undefined ? '—' : (r.channels[x.channel] ?? x.channel)),
    },
    {
      id: 'items',
      header: r.columns.items,
      align: 'right',
      cell: (x) => <span className="tabular-nums">{x.itemCount ?? '—'}</span>,
    },
    {
      id: 'amount',
      header: r.columns.amount,
      align: 'right',
      cell: (x) => <b className="tabular-nums">{naira(x.totalKobo)}</b>,
    },
    {
      id: 'exit',
      header: r.columns.exit,
      cell: (x) => <ExitResult row={x} />,
    },
    {
      id: 'status',
      header: r.columns.status,
      cell: (x) => (
        <StatusChip status={STATUS_CHIP[x.status]} size="sm" label={r.statuses[x.status]} />
      ),
    },
  ];

  const complete = receipts.isSuccess && !receipts.hasNextPage;
  // Every receipt the filters match, from the first page; summed here only if the API sends none.
  const totals = receipts.data?.pages[0]?.totals;
  const summary =
    totals !== undefined
      ? r.totals(totals.count, naira(totals.totalKobo))
      : complete
        ? r.totals(rows.length, naira(rows.reduce((sum, x) => sum + x.totalKobo, 0)))
        : r.more(rows.length);

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{r.title}</h1>
          <span className="t-d-body text-secondary">
            {r.sub(where, r.periodSub[period])}
            {receipts.isSuccess && ` · ${summary}`}
          </span>
        </div>
        <ExportButton datasets={['receipts']} period={period} />
      </div>
      <div
        role="group"
        aria-label={r.filtersLabel}
        className="sk-filters grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_repeat(2,120px)]"
      >
        <TextField
          kind="search"
          label={r.search}
          hint={r.searchHint}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
        <SelectField
          label={r.period}
          value={period}
          onChange={(e) => {
            go({ period: e.target.value === 'today' ? undefined : (e.target.value as Period) });
          }}
        >
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {r.periods[p]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={r.channel}
          value={search.channel ?? ''}
          onChange={(e) => {
            go({ channel: e.target.value === '' ? undefined : e.target.value });
          }}
        >
          <option value="">{r.channels.all}</option>
          {CHANNELS.map((c) => (
            <option key={c} value={c}>
              {r.channels[c]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={r.status}
          value={search.status ?? ''}
          onChange={(e) => {
            go({
              status: e.target.value === '' ? undefined : (e.target.value as ReceiptStatus),
            });
          }}
        >
          <option value="">{r.allStatuses}</option>
          {RECEIPT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {r.statuses[s]}
            </option>
          ))}
        </SelectField>
        <TextField
          kind="number"
          inputMode="decimal"
          label={r.minAmount}
          value={min}
          {...(minKobo === 'bad' ? { error: r.amountError } : {})}
          onChange={(e) => {
            setMin(e.target.value);
          }}
          onBlur={() => {
            go({ min: min.trim() === '' ? undefined : min.trim() });
          }}
        />
        <TextField
          kind="number"
          inputMode="decimal"
          label={r.maxAmount}
          value={max}
          {...(maxKobo === 'bad' ? { error: r.amountError } : {})}
          onChange={(e) => {
            setMax(e.target.value);
          }}
          onBlur={() => {
            go({ max: max.trim() === '' ? undefined : max.trim() });
          }}
        />
      </div>
      {receipts.isError ? (
        <ErrorScreen
          error={receipts.error}
          onRetry={() => void receipts.refetch()}
          onHome={() => void receipts.refetch()}
        />
      ) : receipts.isPending ? (
        <SkeletonTable label={r.loading} rows={8} />
      ) : (
        <Table
          caption={r.caption}
          columns={columns}
          rows={rows}
          rowKey={(x) => x.id}
          rowTone={(x) => (isMismatch(x) ? 'mismatch' : undefined)}
          onRowClick={open}
          minWidth={1000}
          empty={
            search.q === undefined ? (
              <State art="receipt" title={r.none.title} body={r.none.body} />
            ) : (
              <State
                art="receipt"
                title={r.noMatch.title(search.q)}
                body={r.noMatch.body}
                action={{
                  label: r.noMatch.clear,
                  variant: 'secondary',
                  onClick: () => {
                    setTyped('');
                    go({ q: undefined });
                  },
                }}
              />
            )
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="t-d-caption text-muted">{r.live}</span>
              {receipts.hasNextPage && (
                <Button
                  variant="tertiary"
                  size="sm"
                  label={r.loadMore}
                  loading={receipts.isFetchingNextPage}
                  onClick={() => void receipts.fetchNextPage()}
                />
              )}
            </div>
          }
        />
      )}
    </main>
  );
}

const DOT: Record<NonNullable<ReceiptRow['exitResult']>, string> = {
  clear: 'bg-exit-clear',
  match: 'bg-exit-flagged',
  mismatch: 'bg-exit-mismatch',
  invalid: 'bg-exit-invalid',
  abandoned: 'bg-sunken border border-default',
  waiting: 'bg-sunken border border-default',
};

/** A mismatch at the exit; an older API without results marks any flagged basket. */
const isMismatch = (x: ReceiptRow): boolean =>
  x.exitResult === undefined ? x.flagged === true : x.exitResult === 'mismatch';

/** The latest exit check's result, with its exit colour (SD-Receipts). */
function ExitResult({ row }: { row: ReceiptRow }) {
  const result = row.exitResult;
  if (result === undefined)
    return row.flagged === true ? (
      <span className="font-semibold text-exit-mismatch-text">{r.flagged}</span>
    ) : (
      <span className="text-muted">—</span>
    );
  if (result === null) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex items-center gap-[6px] font-semibold">
      <span aria-hidden className={`size-[10px] rounded-full ${DOT[result]}`} />
      {r.exitResults[result]}
    </span>
  );
}

const STATUSES = new Set<string>(RECEIPT_STATUSES);
const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== ''
    ? v.trim()
    : typeof v === 'number'
      ? String(v)
      : undefined;

export const Route = createFileRoute('/_app/receipts/')({
  validateSearch: (s: Record<string, unknown>): Search => {
    const out: Search = {};
    const q = str(s.q);
    if (q !== undefined) out.q = q.slice(0, 60);
    if (PERIODS.includes(s.period as Period) && s.period !== 'today')
      out.period = s.period as Period;
    if ((CHANNELS as readonly unknown[]).includes(s.channel)) out.channel = s.channel as string;
    if (typeof s.status === 'string' && STATUSES.has(s.status))
      out.status = s.status as ReceiptStatus;
    const min = str(s.min);
    const max = str(s.max);
    if (min !== undefined) out.min = min;
    if (max !== undefined) out.max = max;
    return out;
  },
  component: ReceiptsPage,
});
