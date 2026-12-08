// The three reconciliation tabs (SD-Recon): the daily match with its figures, the items that don't
// match (retry the POS posting, or head office resolves with a reason), and one day's payout
// report beside the Skipa till's shift close, with the POS connection and its files.
import {
  Button,
  ConfirmDialog,
  cx,
  Feedback,
  Segmented,
  SelectField,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  TextArea,
  type Status,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { ApiError } from '@skipa/api-client';
import { describeError, ErrorScreen } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { naira, watDate, watTime } from '../../lib/format.ts';
import {
  daysQuery,
  itemsQuery,
  payoutQuery,
  posFilesQuery,
  posHealthQuery,
  REASON_MIN,
  summaryQuery,
  RETRYABLE,
  shiftCloseQuery,
  useReconAction,
  type PosFile,
  type ReconDay,
  type ReconItem,
} from './recon.ts';

const t = en.recon;

/** "Sat 22 Nov" for a calendar date (no time zone shift). */
const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
export const dayLabel = (date: string) =>
  dayFormat.format(new Date(`${date}T00:00:00Z`)).replace(',', '');

const DAY_CHIP: Record<ReconDay['status'], Status> = {
  matched: 'clear',
  mismatch: 'mismatch',
  awaiting_payout: 'pending',
  resolved: 'resolved',
};

function Stat({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'good' | 'bad' | 'neutral';
}) {
  return (
    <div
      className={cx(
        'flex flex-col gap-[2px] rounded-lg border bg-surface px-[18px] py-[14px]',
        tone === 'bad' ? 'border-status-error' : 'border-subtle',
      )}
    >
      <span className="t-d-label text-secondary">{label}</span>
      <span className={cx('t-d-kpi', tone === 'bad' && 'text-status-error-text')}>{value}</span>
      <span
        className={cx(
          't-d-caption',
          tone === 'good'
            ? 'text-status-success-text'
            : tone === 'bad'
              ? 'text-status-error-text'
              : 'text-muted',
        )}
      >
        {sub}
      </span>
    </div>
  );
}

// ---- daily match -------------------------------------------------------------------------------

export function DailyTab({
  branchId,
  headOffice,
  pilot,
  onInvestigate,
  onReport,
}: {
  branchId: string | null;
  /** Head office sees the month's Skipa fees in place of the open items. */
  headOffice: boolean;
  pilot: boolean;
  onInvestigate: (date: string) => void;
  onReport: (date: string) => void;
}) {
  const days = useQuery(daysQuery(branchId));
  const health = useQuery(posHealthQuery());
  const summary = useQuery(summaryQuery(branchId));
  if (days.isError)
    return (
      <ErrorScreen
        error={days.error}
        onRetry={() => void days.refetch()}
        onHome={() => void days.refetch()}
      />
    );
  if (days.isPending) return <SkeletonTable label={t.loading} rows={6} />;
  const rows = days.data;
  const yesterday = rows[1];
  const sum = summary.data;
  const open = rows.reduce((n, d) => n + d.unmatched, 0);
  const h = health.data;

  const columns: TableColumn<ReconDay>[] = [
    {
      id: 'day',
      header: t.days.columns.day,
      cell: (d) => <b className="t-d-label">{dayLabel(d.date)}</b>,
    },
    {
      id: 'receipts',
      header: t.days.columns.receipts,
      align: 'right',
      cell: (d) => d.receipts.toLocaleString('en-NG'),
    },
    { id: 'sales', header: t.days.columns.sales, align: 'right', cell: (d) => naira(d.salesKobo) },
    {
      id: 'pos',
      header: t.days.columns.pos,
      align: 'right',
      cell: (d) => (
        <span
          className={d.posSalesKobo !== d.salesKobo ? 'font-semibold text-status-error-text' : ''}
        >
          {naira(d.posSalesKobo)}
        </span>
      ),
    },
    {
      id: 'payout',
      header: t.days.columns.payout,
      align: 'right',
      cell: (d) =>
        d.payoutKobo !== null ? (
          naira(d.payoutKobo)
        ) : (
          <span className="text-muted">
            {branchId === null ? t.days.waiting : t.days.branchOnly}
          </span>
        ),
    },
    {
      id: 'unmatched',
      header: t.days.columns.unmatched,
      align: 'right',
      cell: (d) => (
        <b className={d.unmatched > 0 ? 'text-status-warning-text' : 'text-muted'}>{d.unmatched}</b>
      ),
    },
    {
      id: 'status',
      header: t.days.columns.status,
      cell: (d) => (
        <StatusChip status={DAY_CHIP[d.status]} size="sm" label={t.days.statuses[d.status]} />
      ),
    },
    {
      id: 'actions',
      header: t.days.columns.actions,
      align: 'right',
      cell: (d) =>
        d.unmatched > 0 ? (
          <Button
            variant="tertiary"
            size="sm"
            label={t.days.investigate}
            aria-label={t.days.investigateFor(dayLabel(d.date))}
            onClick={() => {
              onInvestigate(d.date);
            }}
          />
        ) : (
          <Button
            variant="tertiary"
            size="sm"
            label={t.days.report}
            aria-label={t.days.reportFor(dayLabel(d.date))}
            onClick={() => {
              onReport(d.date);
            }}
          />
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={t.stats.yesterday}
          value={
            yesterday === undefined || yesterday.receipts === 0
              ? t.stats.yesterdayNone
              : t.stats.yesterdayValue(yesterday.receipts - yesterday.unmatched, yesterday.receipts)
          }
          sub={t.stats.toLook(yesterday?.unmatched ?? 0)}
          tone={(yesterday?.unmatched ?? 0) > 0 ? 'bad' : 'good'}
        />
        <Stat
          label={t.stats.month}
          value={
            sum === undefined || sum.matchedFirstTimeBps === null
              ? '—'
              : t.stats.monthValue(sum.matchedFirstTimeBps)
          }
          sub={sum?.matchedFirstTimeBps === null ? t.stats.monthNone : t.stats.monthSub}
          tone={sum?.matchedFirstTimeBps === null ? 'neutral' : 'good'}
        />
        {headOffice && branchId === null ? (
          <Stat
            label={t.stats.fees}
            value={
              typeof sum?.skipaFeesThisMonthKobo === 'number'
                ? naira(sum.skipaFeesThisMonthKobo)
                : '—'
            }
            sub={pilot ? t.stats.feesPilot : t.stats.feesSub}
          />
        ) : (
          <Stat
            label={t.stats.open}
            value={open.toLocaleString('en-NG')}
            sub={t.stats.openSub}
            tone={open > 0 ? 'bad' : 'neutral'}
          />
        )}
        {h === undefined ? (
          <Stat label={t.stats.pos} value="—" sub="" />
        ) : (
          <Stat
            label={t.stats.pos}
            value={t.stats.posStatus[h.status] ?? h.status}
            sub={
              h.status === 'failing'
                ? t.stats.posSub(h.failures24h, h.pendingPostings ?? 0)
                : h.lastSyncAt === null
                  ? ''
                  : t.stats.posLast(watTime(h.lastSyncAt))
            }
            tone={h.status === 'failing' ? 'bad' : 'neutral'}
          />
        )}
      </div>
      <Table
        caption={t.days.caption}
        columns={columns}
        rows={rows}
        rowKey={(d) => d.date}
        rowTone={(d) => (d.unmatched > 0 ? 'mismatch' : undefined)}
        minWidth={960}
        empty={<State art="receipt" title={t.days.empty.title} body={t.days.empty.body} />}
      />
      <span className="t-d-caption text-muted">{t.days.note}</span>
    </div>
  );
}

// ---- unmatched ---------------------------------------------------------------------------------

function Mark({ label, ok }: { label: string; ok: boolean }) {
  return (
    <span
      className={cx(
        't-d-caption inline-flex items-center gap-1 rounded-pill px-2 py-[2px] font-semibold',
        ok
          ? 'bg-status-success-bg text-status-success-text'
          : 'bg-status-error-bg text-status-error-text',
      )}
    >
      <span aria-hidden>{ok ? '✓' : '✕'}</span>
      {label}
      <span className="sr-only">{ok ? t.items.ok : t.items.notOk}</span>
    </span>
  );
}

function ResolveDialog({
  item,
  onClose,
  onDone,
}: {
  item: ReconItem;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const d = t.items.dialog;
  const ref = item.reference ?? item.subjectId;
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const action = useReconAction();
  const bad = reason.trim().length < REASON_MIN;
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      glyph="check"
      title={d.title(ref)}
      description={d.body}
      actions={
        <>
          <Button variant="tertiary" label={d.cancel} onClick={onClose} />
          <Button
            label={d.confirm}
            loading={action.isPending}
            onClick={() => {
              setTried(true);
              if (bad) return;
              action.mutate(
                { kind: 'resolve', itemId: item.id, reason: reason.trim() },
                {
                  onSuccess: () => {
                    onDone(d.done(ref));
                  },
                },
              );
            }}
          />
        </>
      }
    >
      <TextArea
        label={d.reason}
        rows={3}
        maxLength={500}
        value={reason}
        {...(tried && bad ? { error: d.reasonError } : {})}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {action.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
      )}
    </ConfirmDialog>
  );
}

function ItemCard({
  item,
  mayResolve,
  onResolve,
  onDone,
}: {
  item: ReconItem;
  mayResolve: boolean;
  onResolve: () => void;
  onDone: (message: string) => void;
}) {
  const retry = useReconAction();
  const ref = item.reference ?? item.subjectId;
  const open = item.status === 'open';
  return (
    <article
      aria-label={ref}
      className="grid items-center gap-4 overflow-hidden rounded-lg border border-subtle bg-surface py-[14px] pr-5 md:grid-cols-[4px_170px_minmax(0,1fr)_240px]"
    >
      <span
        aria-hidden
        className={cx(
          'self-stretch',
          !open
            ? 'bg-status-success'
            : item.liability === 'skipa'
              ? 'bg-status-error'
              : 'bg-status-warning',
        )}
      />
      <span className="flex flex-col pl-4 md:pl-0">
        <span className="t-ref text-[13px]">{ref}</span>
        {item.amountKobo !== undefined && <b className="t-d-label">{naira(item.amountKobo)}</b>}
        {(typeof item.branchName === 'string' || item.businessDate !== undefined) && (
          <span className="t-d-caption text-muted">
            {[
              item.branchName ?? t.items.wholeStore,
              ...(item.businessDate === undefined ? [] : [dayLabel(item.businessDate)]),
            ].join(' · ')}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-[6px] pl-4 md:pl-0">
        <span className="flex flex-wrap gap-2">
          <Mark label={t.items.marks.receipt} ok={item.receiptOk} />
          <Mark label={t.items.marks.pos} ok={item.posOk} />
          <Mark label={t.items.marks.paystack} ok={item.paystackOk} />
        </span>
        <b className="t-d-label">{t.items.causes[item.cause] ?? item.cause}</b>
        <span className="t-d-caption text-secondary">{item.detail}</span>
      </span>
      <span className="flex flex-col items-end gap-[6px] pl-4 md:pl-0">
        {!open ? (
          <StatusChip status="resolved" size="sm" label={t.items.fixed} />
        ) : RETRYABLE.has(item.cause) ? (
          <Button
            size="sm"
            label={t.items.retry}
            aria-label={t.items.retryFor(ref)}
            loading={retry.isPending}
            onClick={() => {
              retry.mutate(
                { kind: 'retry', itemId: item.id },
                {
                  onSuccess: () => {
                    onDone(t.items.retried(ref));
                  },
                },
              );
            }}
          />
        ) : mayResolve ? (
          <Button
            variant="secondary"
            size="sm"
            label={t.items.resolve}
            aria-label={t.items.resolveFor(ref)}
            onClick={onResolve}
          />
        ) : (
          <span className="t-d-caption text-right text-muted">{t.items.headOffice}</span>
        )}
        {item.liability !== null && item.liability !== undefined && (
          <span className="t-d-caption text-right text-muted">
            {t.items.liability[item.liability]}
          </span>
        )}
        {retry.error !== null && (
          <span className="t-d-caption text-right text-status-error-text">
            {describeError(retry.error).body}
          </span>
        )}
      </span>
    </article>
  );
}

export function UnmatchedTab({
  date,
  days,
  mayResolve,
  onDate,
  onDone,
}: {
  date: string | undefined;
  days: readonly ReconDay[];
  mayResolve: boolean;
  onDate: (date: string | undefined) => void;
  onDone: (message: string) => void;
}) {
  const [status, setStatus] = useState<'open' | 'resolved'>('open');
  const [resolving, setResolving] = useState<ReconItem | null>(null);
  const items = useInfiniteQuery(itemsQuery({ ...(date === undefined ? {} : { date }), status }));
  const rows = items.data?.pages.flatMap((p) => p.data) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <SelectField
          className="w-[220px]"
          label={t.items.day}
          value={date ?? ''}
          onChange={(e) => {
            onDate(e.target.value === '' ? undefined : e.target.value);
          }}
        >
          <option value="">{t.items.allDays}</option>
          {days.map((d) => (
            <option key={d.date} value={d.date}>
              {dayLabel(d.date)}
            </option>
          ))}
        </SelectField>
        <Segmented
          label={t.items.show}
          items={[
            { value: 'open', label: t.items.statuses.open },
            { value: 'resolved', label: t.items.statuses.resolved },
          ]}
          value={status}
          onValueChange={(v) => {
            setStatus(v as 'open' | 'resolved');
          }}
        />
      </div>
      {items.isError ? (
        <ErrorScreen
          error={items.error}
          onRetry={() => void items.refetch()}
          onHome={() => void items.refetch()}
        />
      ) : items.isPending ? (
        <SkeletonTable label={t.loading} rows={3} />
      ) : rows.length === 0 ? (
        <State art="receipt" title={t.items.empty.title} body={t.items.empty.body} />
      ) : (
        <>
          <h2 className="t-d-h3 m-0">
            {status === 'open'
              ? t.items.heading(rows.length)
              : t.items.headingResolved(rows.length)}
          </h2>
          <div className="flex flex-col gap-[10px]">
            {rows.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                mayResolve={mayResolve}
                onResolve={() => {
                  setResolving(item);
                }}
                onDone={onDone}
              />
            ))}
          </div>
          {items.hasNextPage && (
            <div>
              <Button
                variant="tertiary"
                size="sm"
                label={t.items.loadMore}
                loading={items.isFetchingNextPage}
                onClick={() => void items.fetchNextPage()}
              />
            </div>
          )}
        </>
      )}
      <span className="t-d-caption text-muted">{t.items.note}</span>
      {resolving !== null && (
        <ResolveDialog
          key={resolving.id}
          item={resolving}
          onClose={() => {
            setResolving(null);
          }}
          onDone={(message) => {
            setResolving(null);
            onDone(message);
          }}
        />
      )}
    </div>
  );
}

// ---- payout and shift close --------------------------------------------------------------------

function Line({
  label,
  sub,
  value,
  minus,
  total,
}: {
  label: string;
  sub?: string;
  value: string;
  minus?: boolean;
  total?: boolean;
}) {
  return (
    <div
      className={cx(
        'flex justify-between gap-3 py-[10px]',
        total === true ? 'border-t-2 border-(--ink) font-bold' : 'border-t border-subtle',
      )}
    >
      <span className="t-d-body">
        {label}
        {sub !== undefined && (
          <span className="t-d-caption block font-medium text-muted">{sub}</span>
        )}
      </span>
      <span className={cx('t-d-body tabular-nums', minus === true && 'text-status-error-text')}>
        {minus === true ? `−${value}` : value}
      </span>
    </div>
  );
}

function PayoutReportCard({ date }: { date: string }) {
  const p = t.payout;
  const report = useQuery(payoutQuery(date));
  if (report.isError) {
    if (report.error instanceof ApiError && report.error.code === 'SYS-404')
      return <State art="receipt" title={p.none.title} body={p.none.body} />;
    return (
      <ErrorScreen
        error={report.error}
        onRetry={() => void report.refetch()}
        onHome={() => void report.refetch()}
      />
    );
  }
  if (report.isPending) return <SkeletonTable label={t.loading} rows={5} />;
  const r = report.data;
  return (
    <section
      aria-label={p.tieTitle}
      className="flex flex-col gap-1 rounded-lg border border-subtle bg-surface px-6 py-5"
    >
      <h2 className="t-d-h3 m-0 mb-[10px]">{p.tieTitle}</h2>
      <Line label={p.lines.sales} sub={p.lines.salesSub(r.receipts)} value={naira(r.salesKobo)} />
      <Line label={p.lines.fees} value={naira(r.paystackFeesKobo)} minus />
      <Line
        label={p.lines.skipaFee}
        {...(r.skipaFeeKobo === 0 ? { sub: p.lines.skipaFeeSub } : {})}
        value={naira(r.skipaFeeKobo)}
        minus={r.skipaFeeKobo > 0}
      />
      <Line
        label={p.lines.chargebacks}
        value={naira(r.chargebacksKobo)}
        minus={r.chargebacksKobo > 0}
      />
      <Line
        label={p.lines.payout}
        sub={p.lines.payoutSub(r.bankLast4 ?? null, r.bankName ?? null)}
        value={naira(r.payoutKobo)}
        total
      />
      <Line
        label={p.lines.refunds}
        sub={p.lines.refundsSub}
        value={naira(r.refundsPaidByStoreKobo)}
      />
      <Feedback
        kind="alert"
        tone={r.status === 'tied' ? 'success' : r.status === 'mismatch' ? 'error' : 'info'}
        title={
          r.status === 'tied' && typeof r.paidOutOn === 'string'
            ? p.status.tiedOn(r.bankName ?? null, dayLabel(r.paidOutOn))
            : p.status[r.status]
        }
      />
    </section>
  );
}

function ShiftCloseCard({ date, branch }: { date: string; branch: { id: string; name: string } }) {
  const p = t.payout;
  const shift = useQuery(shiftCloseQuery(date, branch.id));
  if (shift.isError)
    return (
      <ErrorScreen
        error={shift.error}
        onRetry={() => void shift.refetch()}
        onHome={() => void shift.refetch()}
      />
    );
  if (shift.isPending) return <SkeletonTable label={t.loading} rows={5} />;
  const s = shift.data;
  const rows: [string, string][] = [
    [p.shift.sales, p.shift.count(s.sales.count, naira(s.sales.amountKobo))],
    ...s.byChannel.map((c): [string, string] => [
      p.shift.channels[c.channel] ?? c.channel,
      p.shift.count(c.count, naira(c.amountKobo)),
    ]),
    [p.shift.refunds, p.shift.refundCount(s.refunds.count, naira(s.refunds.amountKobo))],
    [p.shift.items, s.itemsSold.toLocaleString('en-NG')],
  ];
  return (
    <section
      aria-label={p.shiftTitle}
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-6 py-5"
    >
      <h2 className="t-d-h3 m-0">{p.shiftTitle}</h2>
      <span className="t-d-caption text-muted">{p.shiftSub(dayLabel(date), branch.name)}</span>
      <dl className="t-d-body m-0 grid grid-cols-[116px_minmax(0,1fr)] gap-x-3 gap-y-2">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="m-0 font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <Button
          variant="secondary"
          size="sm"
          icon="receipt"
          label={p.print}
          onClick={() => {
            window.print();
          }}
        />
      </div>
    </section>
  );
}

function PosCard({ onDone }: { onDone: (message: string) => void }) {
  const p = t.payout;
  const health = useQuery(posHealthQuery());
  const files = useQuery(posFilesQuery());
  const action = useReconAction();
  const name = (f: PosFile) =>
    `${p.files.kinds[f.kind] ?? f.kind}${typeof f.businessDate === 'string' ? ` · ${dayLabel(f.businessDate)}` : ''}`;
  const columns: TableColumn<PosFile>[] = [
    {
      id: 'file',
      header: p.files.columns.file,
      cell: (f) => (
        <span className="flex flex-col">
          <b className="t-d-label">{p.files.kinds[f.kind] ?? f.kind}</b>
          <span className="t-d-caption text-muted">{p.files.direction[f.direction]}</span>
        </span>
      ),
    },
    {
      id: 'day',
      header: p.files.columns.day,
      cell: (f) =>
        typeof f.businessDate === 'string' ? dayLabel(f.businessDate) : watDate(f.createdAt),
    },
    {
      id: 'rows',
      header: p.files.columns.rows,
      align: 'right',
      cell: (f) => (f.rowCount ?? 0).toLocaleString('en-NG'),
    },
    {
      id: 'status',
      header: p.files.columns.status,
      cell: (f) => p.files.statuses[f.status] ?? f.status,
    },
    {
      id: 'actions',
      header: p.files.columns.actions,
      align: 'right',
      cell: (f) => (
        <span className="flex justify-end gap-2">
          <Button
            variant="tertiary"
            size="sm"
            icon="download"
            label={p.files.download}
            aria-label={p.files.downloadFor(name(f))}
            onClick={() => {
              action.mutate(
                {
                  kind: 'download',
                  file: f,
                  name: `${f.kind}-${f.businessDate ?? f.id}.csv`,
                },
                {
                  onSuccess: () => {
                    onDone(p.files.downloaded(name(f)));
                  },
                },
              );
            }}
          />
          {f.direction === 'outbound' && f.kind === 'sales_refunds' && f.status !== 'confirmed' && (
            <Button
              variant="secondary"
              size="sm"
              label={p.files.confirm}
              aria-label={p.files.confirmFor(name(f))}
              onClick={() => {
                action.mutate(
                  { kind: 'confirm', fileId: f.id },
                  {
                    onSuccess: () => {
                      onDone(p.files.confirmed(name(f)));
                    },
                  },
                );
              }}
            />
          )}
        </span>
      ),
    },
  ];
  const h = health.data;
  return (
    <section
      aria-label={p.filesTitle}
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-6 py-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="t-d-h3 m-0">{p.posTitle}</h2>
        {h !== undefined && (
          <StatusChip
            status={
              h.status === 'failing' ? 'sync-failed' : h.status === 'live' ? 'synced' : 'draft'
            }
            size="sm"
            label={t.stats.posStatus[h.status] ?? h.status}
          />
        )}
      </div>
      {h !== undefined && (
        <span className="t-d-caption text-secondary">
          {[
            p.pos.mode[h.mode] ?? h.mode,
            ...(h.connector === undefined ? [] : [p.pos.connector(h.connector)]),
            t.stats.posSub(h.failures24h, h.pendingPostings ?? 0),
            ...(h.lastSyncAt === null ? [] : [t.stats.posLast(watTime(h.lastSyncAt))]),
          ].join(' · ')}
        </span>
      )}
      <h3 className="t-d-label m-0">{p.filesTitle}</h3>
      <span className="t-d-caption text-muted">{p.filesIntro}</span>
      {files.isPending ? (
        <SkeletonTable label={t.loading} rows={3} />
      ) : (
        <Table
          caption={p.filesCaption}
          columns={columns}
          rows={files.data ?? []}
          rowKey={(f) => f.id}
          minWidth={640}
          empty={<State art="inbox" title={p.files.empty.title} body={p.files.empty.body} />}
        />
      )}
      {action.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
      )}
    </section>
  );
}

export function PayoutTab({
  date,
  days,
  branches,
  branchId,
  onDate,
  onDone,
}: {
  date: string;
  days: readonly ReconDay[];
  branches: { id: string; name: string }[];
  branchId: string | null;
  onDate: (date: string) => void;
  onDone: (message: string) => void;
}) {
  const p = t.payout;
  const [picked, setPicked] = useState<string | null>(null);
  const branch = branches.find((b) => b.id === (branchId ?? picked)) ??
    branches[0] ?? { id: '', name: '' };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <SelectField
          className="w-[220px]"
          label={p.day}
          value={date}
          onChange={(e) => {
            onDate(e.target.value);
          }}
        >
          {days.map((d) => (
            <option key={d.date} value={d.date}>
              {dayLabel(d.date)}
            </option>
          ))}
        </SelectField>
        {branchId === null && branches.length > 1 && (
          <SelectField
            className="w-[220px]"
            label={p.branch}
            value={branch.id}
            onChange={(e) => {
              setPicked(e.target.value);
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <PayoutReportCard key={date} date={date} />
        {branch.id !== '' && (
          <ShiftCloseCard key={`${date}-${branch.id}`} date={date} branch={branch} />
        )}
      </div>
      <PosCard onDone={onDone} />
    </div>
  );
}
