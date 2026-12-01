// The exit check log table (SD-Exit): time, branch (head office's all branches), receipt, checker,
// result with its exit colour and word, why it was flagged, weight against the expected, notes.
// Mismatches get the mismatch row tone.
import { cx, State, Table, type TableColumn } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import { watWhen } from '../../lib/format.ts';
import { weighed, type ExitCheck } from './exitLog.ts';

const x = en.exitLog;

type ResultKey = keyof typeof x.results;

const DOT: Record<ResultKey, string> = {
  clear: 'bg-exit-clear',
  match: 'bg-exit-flagged',
  mismatch: 'bg-exit-mismatch',
  invalid: 'bg-exit-invalid',
  abandoned: 'bg-sunken border border-default',
  open: 'bg-sunken border border-default',
};

export const resultOf = (check: ExitCheck): ResultKey => check.result ?? 'open';

export function whyFlagged(check: ExitCheck): string {
  const reasons = (check.flagReasons ?? []).map((r) => x.reasons[r] ?? r);
  if (check.randomCheck === true) reasons.push(x.random);
  return reasons.length === 0 ? x.none : reasons.join(' · ');
}

export function ExitLogTable({
  checks,
  now,
  branchName,
  filtered,
}: {
  checks: ExitCheck[];
  now: Date;
  /** Set for head office's all branches: a branch column. */
  branchName: ((branchId: string) => string) | null;
  /** Rows were hidden by search or the result filter. */
  filtered: boolean;
}) {
  const columns: TableColumn<ExitCheck>[] = [
    { id: 'time', header: x.columns.time, cell: (c) => watWhen(c.startedAt, now) },
    ...(branchName === null
      ? []
      : [
          {
            id: 'branch',
            header: x.columns.branch,
            cell: (c: ExitCheck) => branchName(c.branchId),
          },
        ]),
    {
      id: 'receipt',
      header: x.columns.receipt,
      cell: (c) => <span className="t-ref text-[13px]">{c.receiptNumber ?? x.none}</span>,
    },
    { id: 'checker', header: x.columns.checker, cell: (c) => c.checkerName },
    {
      id: 'result',
      header: x.columns.result,
      cell: (c) => {
        const r = resultOf(c);
        return (
          <span className="inline-flex items-center gap-[6px] font-semibold">
            <span aria-hidden className={cx('size-[10px] rounded-full', DOT[r])} />
            {x.results[r]}
          </span>
        );
      },
    },
    {
      id: 'why',
      header: x.columns.why,
      cell: (c) => <span className="text-secondary">{whyFlagged(c)}</span>,
    },
    {
      id: 'weight',
      header: x.columns.weight,
      cell: (c) => {
        const w = weighed(c);
        return w === null ? x.none : x.weight(w.kg, w.diff);
      },
    },
    {
      id: 'notes',
      header: x.columns.notes,
      cell: (c) => (
        <span className="line-clamp-2 block max-w-[280px] whitespace-normal text-secondary">
          {c.notes === null || c.notes === undefined || c.notes === '' ? x.none : c.notes}
        </span>
      ),
    },
  ];
  const empty = filtered ? x.noMatch : x.empty;
  return (
    <Table
      caption={x.caption}
      columns={columns}
      rows={checks}
      rowKey={(c) => c.id}
      rowTone={(c) => (c.result === 'mismatch' ? 'mismatch' : undefined)}
      minWidth={960}
      empty={<State art="inbox" title={empty.title} body={empty.body} />}
    />
  );
}
