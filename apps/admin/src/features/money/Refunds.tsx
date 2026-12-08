// Refunds and disputes · Refunds (SA-Refunds, 8.4): every store's refunds with the store, who pays
// and where each stands, newest first. "Skipa pays" narrows it to system faults (the canvas's tab).
// Read only: each store approves and pays its own refunds. No shopper name (personal data stays
// masked for the super admin); the receipt opens the order's trace.
import {
  Feedback,
  SelectField,
  SkeletonTable,
  State,
  StatusChip,
  Table,
  type Status,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { naira, watDate } from '../../lib/format.ts';
import { adminRefundsQuery, type AdminRefund } from './money.ts';

const t = en.disputes.refunds;

type Who = 'all' | 'skipa' | 'store';
const WHO: Who[] = ['all', 'skipa', 'store'];

const CHIP: Record<AdminRefund['status'], Status> = {
  requested: 'refund-requested',
  awaiting_head_office: 'refund-pending-ho',
  approved: 'approved',
  declined: 'declined',
  paid: 'refunded',
};

export function Refunds() {
  const list = useQuery(adminRefundsQuery);
  const [who, setWho] = useState<Who>('all');
  const all = list.data ?? [];
  const rows = who === 'all' ? all : all.filter((r) => r.liability === who);
  const skipa = rows.filter((r) => r.liability === 'skipa');
  const whoLabel = (w: Who) => (w === 'all' ? t.whoAll : t.liability[w]);

  return (
    <section className="flex flex-col gap-[10px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="t-d-h3 m-0">{t.title}</h2>
        <div className="w-[240px]">
          <SelectField
            label={t.who}
            value={who}
            onChange={(e) => {
              setWho(e.target.value as Who);
            }}
          >
            {WHO.map((w) => (
              <option key={w} value={w}>
                {whoLabel(w)}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
      {list.isError ? (
        <Feedback
          kind="alert"
          tone="error"
          title={describeError(list.error).body}
          action={{ label: en.common.tryAgain, onClick: () => void list.refetch() }}
        />
      ) : list.isPending ? (
        <SkeletonTable label={t.loading} rows={4} />
      ) : (
        <>
          <Table
            caption={t.caption(whoLabel(who))}
            rows={rows}
            rowKey={(r) => r.id}
            minWidth={900}
            empty={
              all.length === 0 ? (
                <State art="receipt" title={t.empty} body={t.emptyBody} />
              ) : (
                <State art="receipt" title={t.emptyFilter} body={t.emptyFilterBody} />
              )
            }
            columns={[
              { id: 'raised', header: t.columns.raised, cell: (r) => watDate(r.createdAt) },
              {
                id: 'receipt',
                header: t.columns.receipt,
                cell: (r) => (
                  <span className="flex flex-col">
                    <Link
                      to="/transactions/$orderId"
                      params={{ orderId: r.orderId }}
                      className="t-ref text-[13px] text-primary underline-offset-2 hover:underline"
                    >
                      {r.receiptNumber ?? r.orderId.slice(-8)}
                    </Link>
                    <span className="t-d-caption text-muted">
                      {[r.storeName, r.branchName].filter((x) => x !== undefined).join(' · ') ||
                        '—'}
                    </span>
                  </span>
                ),
              },
              {
                id: 'amount',
                header: t.columns.amount,
                align: 'right',
                cell: (r) => <b>{naira(r.amountKobo)}</b>,
              },
              {
                id: 'reason',
                header: t.columns.reason,
                cell: (r) => t.reasons[r.reason] ?? r.reason,
              },
              {
                id: 'who',
                header: t.columns.who,
                cell: (r) =>
                  r.liability === undefined ? (
                    '—'
                  ) : (
                    <span
                      className={
                        r.liability === 'skipa' ? 'font-semibold text-status-error-text' : undefined
                      }
                    >
                      {t.liability[r.liability]}
                    </span>
                  ),
              },
              {
                id: 'status',
                header: t.columns.status,
                cell: (r) => (
                  <span className="flex flex-col items-start gap-1">
                    <StatusChip status={CHIP[r.status]} label={t.chips[r.status]} size="sm" />
                    {(r.paidAt ?? null) !== null && (
                      <span className="t-d-caption text-muted">
                        {t.paidOn(watDate(r.paidAt ?? ''))}
                      </span>
                    )}
                  </span>
                ),
              },
            ]}
          />
          {skipa.length > 0 && (
            <span className="t-d-caption text-secondary">
              {t.skipaTotal(naira(skipa.reduce((n, r) => n + r.amountKobo, 0)), skipa.length)}
            </span>
          )}
        </>
      )}
    </section>
  );
}
