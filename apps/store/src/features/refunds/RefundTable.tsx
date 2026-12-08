// One tab of refunds (SD-Refunds table): when it was asked for and how long it has waited (or, to
// record, how long since it was approved), the receipt and the shopper's store label, the amount,
// the shopper's reason and words, what Skipa found (Paystack charges, the exit check), the status,
// and the next step for this person. On All branches the branch follows the shopper under the
// receipt (a column of its own would push the actions off the table). Oldest first.
import { Button, State, StatusChip, Table, type Status, type TableColumn } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import { age, naira, watWhen } from '../../lib/format.ts';
import type { Refund } from './refunds.ts';

const r = en.refunds;

const CHIP: Record<Refund['status'], Status> = {
  requested: 'refund-requested',
  awaiting_head_office: 'refund-pending-ho',
  approved: 'approved',
  declined: 'declined',
  paid: 'refunded',
};

export function RefundStatus({ refund }: { refund: Refund }) {
  return <StatusChip status={CHIP[refund.status]} size="sm" label={r.status[refund.status]} />;
}

export const reasonLabel = (reason: string): string => r.reasons[reason] ?? reason;

export const receiptOf = (refund: Refund): string => refund.receiptNumber ?? refund.orderId;

/** What Skipa found: more than one successful charge, then the latest exit check. */
export function foundLines(refund: Refund): string[] {
  const f = refund.findings;
  if (f === undefined) return [];
  return [
    ...(f.successfulCharges >= 2 ? [r.found.charges(f.successfulCharges)] : []),
    r.found.exit[f.exitResult ?? 'none'] ?? r.found.exit.none ?? '',
  ];
}

const DAY_MS = 24 * 60 * 60_000;

export type RefundTab = 'decide' | 'head-office' | 'record';

export interface RefundTableProps {
  tab: RefundTab;
  caption: string;
  refunds: Refund[];
  now: Date;
  /** The next step this person may take on a row, or null when it isn't theirs. */
  action: (refund: Refund) => { label: string; onClick: () => void; decline?: () => void } | null;
  /** Shown in place of a step when the row waits for someone else. */
  waitingFor?: string;
  /** Head office's All branches: a branch column. */
  allBranches?: boolean;
}

export function RefundTable({
  tab,
  caption,
  refunds,
  now,
  action,
  waitingFor,
  allBranches = false,
}: RefundTableProps) {
  const empty = r.empty[tab === 'head-office' ? 'headOffice' : tab];
  const columns: TableColumn<Refund>[] = [
    {
      id: 'requested',
      header: r.columns.requested,
      cell: (refund) => (
        <span className="flex flex-col">
          <span>{watWhen(refund.createdAt, now)}</span>
          <Waited refund={refund} tab={tab} now={now} />
        </span>
      ),
    },
    {
      id: 'receipt',
      header: r.columns.receipt,
      cell: (refund) => (
        <span className="flex flex-col">
          <span className="t-ref text-[13px]">{receiptOf(refund)}</span>
          <span className="t-d-caption text-muted">
            {[refund.shopperLabel, allBranches ? refund.branchName : undefined]
              .filter((x) => x !== undefined && x !== '')
              .join(' · ')}
          </span>
        </span>
      ),
    },
    {
      id: 'amount',
      header: r.columns.amount,
      align: 'right',
      cell: (refund) => <b>{naira(refund.amountKobo)}</b>,
    },
    {
      id: 'reason',
      header: r.columns.reason,
      cell: (refund) => (
        <span className="flex max-w-[280px] flex-col whitespace-normal">
          <span>{reasonLabel(refund.reason)}</span>
          {refund.note !== null && refund.note !== undefined && refund.note !== '' && (
            <span className="t-d-caption line-clamp-2 text-secondary">{refund.note}</span>
          )}
        </span>
      ),
    },
    {
      id: 'found',
      header: r.columns.found,
      cell: (refund) => (
        <span className="flex max-w-[200px] flex-col whitespace-normal text-secondary">
          {foundLines(refund).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      ),
    },
    {
      id: 'status',
      header: r.columns.status,
      cell: (refund) => <RefundStatus refund={refund} />,
    },
    {
      id: 'actions',
      header: r.columns.actions,
      align: 'right',
      cell: (refund) => {
        const next = action(refund);
        if (next === null)
          return waitingFor === undefined ? null : (
            <span className="t-d-caption text-muted">{waitingFor}</span>
          );
        // The receipt names the row for screen readers ("Approve, LK-04818").
        const label = `${receiptOf(refund)} ${naira(refund.amountKobo)}`;
        return (
          <span className="inline-flex gap-[6px]">
            {next.decline !== undefined && (
              <Button
                variant="secondary"
                size="sm"
                label={r.decline}
                aria-describedby={`refund-${refund.id}`}
                onClick={next.decline}
              />
            )}
            <Button
              size="sm"
              label={next.label}
              aria-describedby={`refund-${refund.id}`}
              onClick={next.onClick}
            />
            <span id={`refund-${refund.id}`} hidden>
              {label}
            </span>
          </span>
        );
      },
    },
  ];
  return (
    <Table
      caption={caption}
      columns={columns}
      rows={refunds}
      rowKey={(refund) => refund.id}
      minWidth={980}
      empty={<State art="inbox" title={empty.title} body={empty.body} />}
    />
  );
}

/**
 * How long the row has waited: since the request to decide, or since approval to record, in red
 * once the store is past the 24 hours to pay (PAY-022).
 */
function Waited({ refund, tab, now }: { refund: Refund; tab: RefundTab; now: Date }) {
  if (tab !== 'record')
    return (
      <span className="t-d-caption font-semibold text-muted">
        {r.waiting(age(refund.createdAt, now))}
      </span>
    );
  const approved = refund.approvedAt;
  if (approved === null || approved === undefined) return null;
  const since = now.getTime() - Date.parse(approved);
  const late = since >= DAY_MS;
  return (
    <span className={`t-d-caption font-semibold ${late ? 'text-status-error-text' : 'text-muted'}`}>
      {late ? r.approvedHours(Math.floor(since / 3_600_000)) : r.approvedAgo(age(approved, now))}
      {late && <span className="sr-only">{` · ${r.payBy}`}</span>}
    </span>
  );
}
