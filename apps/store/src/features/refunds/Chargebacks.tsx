// Chargebacks (SD-Refunds, Chargebacks tab, PY-09): Skipa answers each one through Paystack with the
// receipt and exit check log; the store only reads here. When the bank raised it, the receipt (with
// its branch on All branches), the amount, the issuer's reason, the evidence, the deadline, who
// pays.
import { State, StatusChip, Table, type Status, type TableColumn } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import { naira, watDate } from '../../lib/format.ts';
import type { Dispute } from './refunds.ts';

const c = en.refunds.chargebacks;

const CHIP: Record<Dispute['status'], Status> = {
  open: 'disputed',
  evidence_submitted: 'in-review',
  awaiting_bank: 'in-review',
  won: 'chargeback-won',
  lost: 'chargeback-lost',
  accepted: 'chargeback-lost',
};

/** Still open and due within two days: the date shows in red. */
const DUE_SOON_MS = 2 * 24 * 60 * 60_000;
const OPEN: readonly Dispute['status'][] = ['open', 'evidence_submitted', 'awaiting_bank'];

export function Chargebacks({
  disputes,
  now,
  allBranches = false,
}: {
  disputes: Dispute[];
  now: Date;
  allBranches?: boolean;
}) {
  const columns: TableColumn<Dispute>[] = [
    {
      id: 'raised',
      header: c.columns.raised,
      cell: (d) => (d.createdAt === undefined ? '' : watDate(d.createdAt)),
    },
    {
      id: 'receipt',
      header: c.columns.receipt,
      cell: (d) => (
        <span className="flex flex-col">
          <span className="t-ref text-[13px]">{d.orderNumber ?? d.orderId}</span>
          {allBranches && d.branchName !== undefined && (
            <span className="t-d-caption text-muted">{d.branchName}</span>
          )}
        </span>
      ),
    },
    {
      id: 'amount',
      header: c.columns.amount,
      align: 'right',
      cell: (d) => <b>{naira(d.amountKobo)}</b>,
    },
    {
      id: 'reason',
      header: c.columns.reason,
      cell: (d) => d.category ?? c.noReason,
    },
    {
      id: 'evidence',
      header: c.columns.evidence,
      cell: (d) =>
        d.evidenceSubmittedAt === null || d.evidenceSubmittedAt === undefined
          ? c.evidenceNotYet
          : c.evidenceAuto(watDate(d.evidenceSubmittedAt)),
    },
    {
      id: 'due',
      header: c.columns.due,
      cell: (d) => {
        const soon = OPEN.includes(d.status) && Date.parse(d.dueAt) - now.getTime() < DUE_SOON_MS;
        return (
          <span className={soon ? 'font-semibold text-status-error-text' : 'font-semibold'}>
            {watDate(d.dueAt)}
          </span>
        );
      },
    },
    {
      id: 'paid-by',
      header: c.columns.paidBy,
      cell: (d) => (d.liability === undefined ? c.liabilityUnknown : c.liability[d.liability]),
    },
    {
      id: 'status',
      header: c.columns.status,
      cell: (d) => <StatusChip status={CHIP[d.status]} size="sm" label={c.status[d.status]} />,
    },
  ];
  return (
    <Table
      caption={c.caption}
      columns={columns}
      rows={disputes}
      rowKey={(d) => d.id}
      minWidth={960}
      empty={<State art="inbox" title={c.empty.title} body={c.empty.body} />}
    />
  );
}
