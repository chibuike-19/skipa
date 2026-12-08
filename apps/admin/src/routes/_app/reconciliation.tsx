// Reconciliation (SA-Recon, 11.1, PO-07): receipt vs POS sale vs Paystack settlement for every
// store, matched overnight for the day before. The last 7 days as a grid of stores by day (one
// request per day, as the API answers a day at a time), the figures over the week, every store's
// figures for the day picked (yesterday at first), and "Unmatched to investigate": every store's
// open items. A super admin runs the day picked again ("Run again now", PO-07): the API queues
// each store's match and audits it; the page reads the day again a minute later.
import { hasPermission } from '@skipa/domain/rbac';
import { addWatDays, watDate, type WatDate } from '@skipa/domain/time';
import {
  Button,
  Feedback,
  Kpi,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  cx,
  type Status,
} from '@skipa/ui';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { describeError, ErrorScreen } from '../../errors.tsx';
import {
  cellKind,
  matchedPct,
  reconDayQuery,
  reconDays,
  reconItemsQuery,
  useRunRecon,
  type CellKind,
  type ReconDay,
} from '../../features/money/money.ts';
import { storesQuery } from '../../features/stores/stores.ts';
import { en } from '../../i18n/en.ts';
import { useFlash } from '../../lib/flash.ts';
import { calendarDate, naira, useMinute } from '../../lib/format.ts';
import { kpiLink } from '../../lib/kpiLink.tsx';
import { useStaff } from '../../session.ts';

const t = en.recon;

const shortDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
/** "2026-11-22" → "Sat 22". */
const dayLabel = (date: WatDate): string =>
  shortDay.format(new Date(`${date}T00:00:00Z`)).replace(',', '');

const CELL: Record<CellKind, string> = {
  matched: 'bg-status-success-bg text-status-success-text',
  resolved: 'bg-status-success-bg text-status-success-text',
  mismatch: 'bg-status-error-bg text-status-error-text',
  awaiting: 'bg-sunken text-muted',
  none: 'text-muted',
};

const STATUS_CHIP: Record<ReconDay['status'], Status> = {
  matched: 'synced',
  mismatch: 'mismatch',
  awaiting_payout: 'refund-pending-ho',
  resolved: 'resolved',
};

function cellText(kind: CellKind, day: ReconDay | undefined): { short: string; long: string } {
  switch (kind) {
    case 'matched':
      return { short: '✓', long: t.cell.matched };
    case 'resolved':
      return { short: t.fixedShort, long: t.cell.resolved };
    case 'mismatch':
      return { short: String(day?.unmatched ?? 0), long: t.cell.mismatch(day?.unmatched ?? 0) };
    case 'awaiting':
      return { short: '…', long: t.cell.awaiting };
    case 'none':
      return { short: '—', long: t.cell.none };
  }
}

interface GridRow {
  organisationId: string;
  name: string;
  days: (ReconDay | undefined)[];
}

function Reconciliation() {
  const navigate = useNavigate();
  const now = useMinute();
  const { date: picked } = Route.useSearch();
  const dates = reconDays(now);
  const yesterday = dates[dates.length - 1] ?? addWatDays(watDate(now), -1);
  const selected = picked !== undefined && dates.includes(picked) ? picked : yesterday;
  const days = useQueries({ queries: dates.map((d) => reconDayQuery(d)) });
  const stores = useQuery(storesQuery({ q: '', status: null }));
  const items = useQuery(reconItemsQuery);
  const staff = useStaff();
  const canRun = staff !== null && hasPermission(staff.role, 'admin.billing');
  const run = useRunRecon();
  const queryClient = useQueryClient();
  const [flash, show] = useFlash();

  const pending = days.some((q) => q.isPending);
  const failed = days.find((q) => q.isError);
  const byDate = new Map(dates.map((d, i) => [d, days[i]?.data ?? []]));
  const allDays = [...byDate.values()].flat();

  // Stores with days, then the other stores the platform has (still onboarding: no days yet).
  const names = new Map<string, string>();
  for (const d of allDays)
    if (d.organisationId !== undefined) names.set(d.organisationId, d.storeName ?? '');
  for (const o of stores.data ?? [])
    if (o.status !== 'ended' && !names.has(o.id)) names.set(o.id, o.name);
  const grid: GridRow[] = [...names.entries()].map(([organisationId, name]) => ({
    organisationId,
    name,
    days: dates.map((date) => byDate.get(date)?.find((d) => d.organisationId === organisationId)),
  }));

  const receipts = allDays.reduce((n, d) => n + d.receipts, 0);
  const unmatched = allDays.reduce((n, d) => n + d.unmatched, 0);
  const unmatchedStores = new Set(
    allDays.filter((d) => d.unmatched > 0).map((d) => d.organisationId),
  ).size;
  const tied = allDays.filter((d) => d.payoutKobo !== null).length;
  const due = allDays.filter((d) => d.status === 'awaiting_payout').length;
  const fixed = allDays.filter((d) => d.status === 'resolved').length;
  const k = t.figures;
  const common = { renderLink: kpiLink, loading: pending, loadingLabel: t.loading };

  const pick = (date: WatDate) => {
    void navigate({
      to: '/reconciliation',
      search: date === yesterday ? {} : { date },
      replace: true,
    });
  };
  const dayRows = byDate.get(selected) ?? [];
  const dayName = calendarDate(selected);

  const runAgain = () => {
    run.mutate(selected, {
      onSuccess: (queued) => {
        show(t.run.queued(dayName, queued.queued));
        // The jobs take about a minute; read the day and the items again then.
        window.setTimeout(() => {
          void queryClient.invalidateQueries({ queryKey: ['admin', 'recon'] });
        }, 60_000);
      },
    });
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{t.title}</h1>
          <span className="t-d-body text-secondary">{t.sub}</span>
        </div>
        {canRun && (
          <Button
            variant="secondary"
            size="sm"
            icon="refresh"
            label={t.run.label(dayName)}
            loading={run.isPending}
            onClick={runAgain}
          />
        )}
      </div>
      {flash !== null && <Feedback kind="toast" tone="success" title={flash} />}
      {run.error !== null && (
        <Feedback
          kind="alert"
          tone="error"
          title={describeError(run.error).body}
          onDismiss={() => {
            run.reset();
          }}
        />
      )}

      {failed !== undefined ? (
        <ErrorScreen
          error={failed.error}
          onRetry={() => {
            for (const q of days) if (q.isError) void q.refetch();
          }}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi
              {...common}
              label={k.matched}
              value={matchedPct(allDays) === null ? '—' : `${matchedPct(allDays) ?? ''}%`}
              delta={{
                text: k.matchedDetail(receipts - unmatched, receipts),
                glyph: 'check',
                tone: unmatched === 0 ? 'good' : 'neutral',
              }}
              definition={k.matchedDef}
              href="/reconciliation"
            />
            <Kpi
              {...common}
              label={k.unmatched}
              value={String(unmatched)}
              alert={unmatched > 0}
              delta={{
                text: k.unmatchedDetail(unmatchedStores),
                glyph: 'alert',
                tone: unmatched > 0 ? 'bad' : 'good',
              }}
              definition={k.unmatchedDef}
              href="/reconciliation"
            />
            <Kpi
              {...common}
              label={k.payouts}
              value={k.payoutsValue(tied, tied + due)}
              delta={{ text: k.payoutsDetail(due), glyph: 'clock', tone: 'neutral' }}
              definition={k.payoutsDef}
              href="/reconciliation"
            />
            <Kpi
              {...common}
              label={k.fixed}
              value={String(fixed)}
              delta={{ text: k.fixedDetail, glyph: 'edit', tone: 'neutral' }}
              definition={k.fixedDef}
              href="/reconciliation"
            />
          </div>

          <section className="flex flex-col gap-[10px]">
            <h2 className="t-d-h3 m-0">{t.gridTitle}</h2>
            {pending || stores.isPending ? (
              <SkeletonTable label={t.loading} rows={4} />
            ) : (
              <Table
                caption={t.gridCaption}
                rows={grid}
                rowKey={(r) => r.organisationId}
                minWidth={860}
                empty={<State art="receipt" title={t.empty} body={t.emptyBody} />}
                columns={[
                  {
                    id: 'store',
                    header: t.store,
                    cell: (r) => <b className="t-d-label">{r.name}</b>,
                  },
                  ...dates.map((date, i) => ({
                    id: date,
                    header: dayLabel(date),
                    cell: (r: GridRow) => {
                      const day = r.days[i];
                      const kind = cellKind(day);
                      const text = cellText(kind, day);
                      return (
                        <button
                          type="button"
                          aria-label={t.open(r.name, dayLabel(date), text.long)}
                          aria-pressed={date === selected}
                          title={text.long}
                          onClick={() => {
                            pick(date);
                          }}
                          className={cx(
                            'inline-flex h-[28px] min-w-[44px] items-center justify-center rounded-[8px] px-2 font-ui text-[12px] font-bold',
                            CELL[kind],
                          )}
                        >
                          {text.short}
                        </button>
                      );
                    },
                  })),
                  {
                    id: 'matched',
                    header: t.matchedCol,
                    align: 'right',
                    cell: (r) => {
                      const pct = matchedPct(r.days.filter((d) => d !== undefined));
                      return <b>{pct === null ? '—' : `${pct}%`}</b>;
                    },
                  },
                ]}
              />
            )}
          </section>

          <section className="flex flex-col gap-[10px]">
            <h2 className="t-d-h3 m-0">{t.dayTitle(dayName)}</h2>
            {pending ? (
              <SkeletonTable label={t.loading} rows={3} />
            ) : (
              <Table
                caption={t.dayCaption(dayName)}
                rows={dayRows}
                rowKey={(d) => d.organisationId ?? d.storeName ?? ''}
                minWidth={900}
                rowTone={(d) => (d.status === 'mismatch' ? 'mismatch' : undefined)}
                empty={<State art="receipt" title={t.noDay} body={t.noDayBody} />}
                columns={[
                  {
                    id: 'store',
                    header: t.columns.store,
                    cell: (d) => <b className="t-d-label">{d.storeName ?? '—'}</b>,
                  },
                  {
                    id: 'receipts',
                    header: t.columns.receipts,
                    align: 'right',
                    cell: (d) => d.receipts.toLocaleString('en-NG'),
                  },
                  {
                    id: 'sales',
                    header: t.columns.sales,
                    align: 'right',
                    cell: (d) => naira(d.salesKobo),
                  },
                  {
                    id: 'pos',
                    header: t.columns.pos,
                    align: 'right',
                    cell: (d) => naira(d.posSalesKobo),
                  },
                  {
                    id: 'difference',
                    header: t.columns.difference,
                    align: 'right',
                    cell: (d) => {
                      const diff = d.salesKobo - d.posSalesKobo;
                      return diff === 0 ? (
                        '—'
                      ) : (
                        <b className="text-status-error-text">{naira(Math.abs(diff))}</b>
                      );
                    },
                  },
                  {
                    id: 'payout',
                    header: t.columns.payout,
                    align: 'right',
                    cell: (d) => (d.payoutKobo === null ? t.awaitingPayout : naira(d.payoutKobo)),
                  },
                  {
                    id: 'unmatched',
                    header: t.columns.unmatched,
                    align: 'right',
                    cell: (d) => String(d.unmatched),
                  },
                  {
                    id: 'status',
                    header: t.columns.status,
                    cell: (d) => (
                      <StatusChip
                        status={STATUS_CHIP[d.status]}
                        label={t.status[d.status]}
                        size="sm"
                      />
                    ),
                  },
                ]}
              />
            )}
          </section>

          <section className="flex flex-col gap-[10px]">
            <h2 className="t-d-h3 m-0">{t.items.title}</h2>
            {items.isError ? (
              <Feedback
                kind="alert"
                tone="error"
                title={describeError(items.error).body}
                action={{ label: en.common.tryAgain, onClick: () => void items.refetch() }}
              />
            ) : items.isPending ? (
              <SkeletonTable label={t.loading} rows={3} />
            ) : (
              <Table
                caption={t.items.caption}
                rows={items.data}
                rowKey={(i) => i.id}
                minWidth={900}
                empty={<State art="receipt" title={t.items.empty} body={t.items.emptyBody} />}
                columns={[
                  {
                    id: 'day',
                    header: t.items.columns.day,
                    cell: (i) =>
                      i.businessDate === undefined ? '—' : dayLabel(i.businessDate as WatDate),
                  },
                  {
                    id: 'store',
                    header: t.items.columns.store,
                    cell: (i) => (
                      <span className="flex flex-col">
                        <b className="t-d-label">{i.storeName ?? '—'}</b>
                        {(i.branchName ?? null) !== null && (
                          <span className="t-d-caption text-muted">{i.branchName}</span>
                        )}
                      </span>
                    ),
                  },
                  {
                    id: 'reference',
                    header: t.items.columns.reference,
                    cell: (i) => <span className="t-ref text-[13px]">{i.reference ?? '—'}</span>,
                  },
                  {
                    id: 'cause',
                    header: t.items.columns.cause,
                    cell: (i) => (
                      <span className="flex max-w-[360px] flex-col">
                        <b>{t.items.causes[i.cause] ?? i.cause}</b>
                        <span className="t-d-caption whitespace-normal text-secondary">
                          {i.detail}
                        </span>
                      </span>
                    ),
                  },
                  {
                    id: 'amount',
                    header: t.items.columns.amount,
                    align: 'right',
                    cell: (i) => (i.amountKobo === undefined ? '—' : <b>{naira(i.amountKobo)}</b>),
                  },
                  {
                    id: 'who',
                    header: t.items.columns.who,
                    cell: (i) =>
                      i.liability === 'skipa' || i.liability === 'store'
                        ? t.items.liability[i.liability]
                        : '—',
                  },
                ]}
              />
            )}
            <span className="t-d-caption text-muted">{t.itemsNote}</span>
          </section>
        </>
      )}
    </main>
  );
}

interface Search {
  date?: WatDate;
}

export const Route = createFileRoute('/_app/reconciliation')({
  validateSearch: (s: Record<string, unknown>): Search =>
    typeof s.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date)
      ? { date: s.date as WatDate }
      : {},
  component: Reconciliation,
});
