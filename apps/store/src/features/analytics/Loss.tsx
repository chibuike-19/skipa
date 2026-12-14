// Weekly loss report (SD-07, D-21; pilot stores only, CS-07): each branch and category's stock-count
// loss for a week against its baseline plus the agreed margin, as the API works it out. A category
// not counted yet can be counted here (POST /v1/store/loss-counts; one count per week).
import { ApiError } from '@skipa/api-client';
import { parseNaira } from '@skipa/domain/money';
import { addWatDays, parseWatDate } from '@skipa/domain/time';
import {
  Button,
  ConfirmDialog,
  Feedback,
  SkeletonTable,
  StatusChip,
  type Status,
  Table,
  TextField,
  type TableColumn,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import {
  lastFullWeek,
  lossQuery,
  percentBps,
  useRecordLossCount,
  type LossCategory,
  type LossStatus,
} from './analytics.ts';

const l = en.analytics.loss;

const CHIP: Record<LossStatus, Status> = {
  within: 'clear',
  over: 'mismatch',
  no_baseline: 'draft',
  no_count: 'in-progress',
  no_sales: 'draft',
};

const weekFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
/** "17 Nov 2026" for a WAT Monday. */
export const weekOf = (monday: string) => weekFormat.format(new Date(`${monday}T12:00:00Z`));

function kobo(text: string): number | null {
  try {
    return parseNaira(text);
  } catch {
    return null;
  }
}

function CountDialog({
  row,
  weekStart,
  onClose,
  onDone,
}: {
  row: LossCategory;
  weekStart: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const record = useRecordLossCount();
  const [amount, setAmount] = useState('');
  const [tried, setTried] = useState(false);
  const value = kobo(amount);
  const label = `${row.branchName} · ${row.categoryName}`;
  const failure = record.error === null ? null : describeError(record.error);
  const conflict = record.error instanceof ApiError && record.error.code === 'SYS-409';
  return (
    <ConfirmDialog
      open
      alert={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={l.dialogTitle(label)}
      description={l.dialogBody(weekOf(weekStart))}
      actions={
        <>
          <Button variant="tertiary" label={l.cancel} onClick={onClose} />
          <Button
            label={l.save}
            loading={record.isPending}
            onClick={() => {
              setTried(true);
              if (value === null) return;
              record.mutate(
                {
                  branchId: row.branchId,
                  categoryId: row.categoryId,
                  weekStart,
                  lossKobo: value,
                },
                {
                  onSuccess: () => {
                    onDone(l.saved(label, weekOf(weekStart)));
                  },
                },
              );
            }}
          />
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {failure !== null && (
          <Feedback kind="alert" tone="error" title={conflict ? l.already : failure.body} />
        )}
        <TextField
          label={l.amount}
          hint={l.amountHint}
          kind="number"
          inputMode="decimal"
          value={amount}
          {...(tried && value === null ? { error: l.amountError } : {})}
          onChange={(e) => {
            setAmount(e.target.value);
          }}
        />
      </div>
    </ConfirmDialog>
  );
}

export function LossSection({
  weekStart,
  onWeek,
  mayCount,
  onDone,
}: {
  weekStart: string | undefined;
  onWeek: (weekStart: string | undefined) => void;
  /** Whether this person may count a branch (managers: their branches; head office: all). */
  mayCount: (branchId: string) => boolean;
  onDone: (message: string) => void;
}) {
  const loss = useQuery(lossQuery(weekStart));
  const [counting, setCounting] = useState<LossCategory | null>(null);
  const week = loss.data?.weekStart ?? weekStart ?? lastFullWeek(new Date());
  const latest = lastFullWeek(new Date());

  const columns: TableColumn<LossCategory>[] = [
    {
      id: 'category',
      header: l.columns.category,
      cell: (r) => <b>{`${r.branchName} · ${r.categoryName}`}</b>,
    },
    {
      id: 'loss',
      header: l.columns.loss,
      align: 'right',
      cell: (r) => (r.lossKobo === null ? '—' : naira(r.lossKobo)),
    },
    {
      id: 'sales',
      header: l.columns.sales,
      align: 'right',
      cell: (r) => (r.skipaSalesKobo === null ? '—' : naira(r.skipaSalesKobo)),
    },
    {
      id: 'rate',
      header: l.columns.rate,
      align: 'right',
      cell: (r) => (r.lossRateBps === null ? '—' : percentBps(r.lossRateBps)),
    },
    {
      id: 'allowed',
      header: l.columns.allowed,
      align: 'right',
      cell: (r) => (r.allowedBps === null ? '—' : percentBps(r.allowedBps)),
    },
    {
      id: 'status',
      header: l.columns.status,
      cell: (r) =>
        r.status === 'no_count' && mayCount(r.branchId) ? (
          <span className="flex items-center gap-3">
            <StatusChip status={CHIP.no_count} label={l.status.no_count} />
            <Button
              variant="link"
              size="sm"
              label={l.enterCount}
              aria-label={l.enterCountFor(`${r.branchName} · ${r.categoryName}`)}
              onClick={() => {
                setCounting(r);
              }}
            />
          </span>
        ) : (
          <StatusChip status={CHIP[r.status]} label={l.status[r.status]} />
        ),
    },
  ];

  const shift = (days: number) => {
    const next = addWatDays(parseWatDate(week), days);
    onWeek(next === latest ? undefined : next);
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <h2 className="t-d-h3 m-0">{l.title}</h2>
          <span className="t-d-caption text-muted">{l.sub(weekOf(week))}</span>
        </span>
        <span
          className="flex items-center gap-2 max-md:flex-wrap"
          role="group"
          aria-label={l.weekLabel}
        >
          <Button
            variant="secondary"
            size="sm"
            icon="chevron-left"
            label={l.previousWeek}
            onClick={() => {
              shift(-7);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            icon="chevron-right"
            label={l.nextWeek}
            disabled={week >= latest}
            onClick={() => {
              shift(7);
            }}
          />
        </span>
      </div>
      {loss.isError ? (
        <Feedback kind="alert" tone="error" title={describeError(loss.error).body} />
      ) : loss.data === undefined ? (
        <SkeletonTable label={en.analytics.loading} rows={4} />
      ) : (
        <>
          {loss.data.categories.length > 0 && (
            <p
              role="status"
              className={
                loss.data.over > 0
                  ? 't-d-label m-0 text-status-error-text'
                  : 't-d-label m-0 text-status-success-text'
              }
            >
              {l.over(loss.data.over)}
            </p>
          )}
          <Table
            caption={l.caption}
            columns={columns}
            rows={loss.data.categories}
            rowKey={(r) => `${r.branchId}|${r.categoryId}`}
            rowTone={(r) => (r.status === 'over' ? 'mismatch' : undefined)}
            empty={<span className="t-d-body text-muted">{l.none}</span>}
          />
          <span className="t-d-caption text-muted">{l.allowedHint}</span>
        </>
      )}
      {counting !== null && (
        <CountDialog
          row={counting}
          weekStart={week}
          onClose={() => {
            setCounting(null);
          }}
          onDone={(message) => {
            setCounting(null);
            onDone(message);
          }}
        />
      )}
    </section>
  );
}
