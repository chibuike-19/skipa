// One receipt (SD-Receipts detail, SD-02, CS-01, PY-09): what was bought, how it was paid and
// settled, the exit check, any refund or chargeback, and the order's timeline, which is the audit
// trail. A paid or exited order can be refunded in full from here (PY-07); the refund then waits
// on the Refunds page like any other.
//
// Not shown, for want of contract fields (progress log, F5 gaps): the shopper's name and consent,
// the check-in step and device, the account the payout settles to, and the POS price time.
import { REFUNDABLE_ORDER_STATUSES } from '@skipa/domain/refunds';
import { Breadcrumbs, Button, Feedback, State, StatusChip, type RenderLink } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';

import { ApiError } from '@skipa/api-client';
import { ErrorScreen } from '../../errors.tsx';
import { receiptQuery, STATUS_CHIP, type ReceiptTrace } from '../../features/receipts/receipts.ts';
import { useMinute } from '../../features/shell/clock.ts';
import { useFlash } from '../../features/shell/flash.ts';
import { RefundDialog } from '../../features/support/TicketParts.tsx';
import { en } from '../../i18n/en.ts';
import { naira, watDate, watTime, watWhen } from '../../lib/format.ts';

const r = en.receipts;
const d = r.detail;

const toReceipts: RenderLink = ({ children, className }) => (
  <Link to="/receipts" className={className}>
    {children}
  </Link>
);

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="t-d-body m-0 grid grid-cols-[124px_minmax(0,1fr)] gap-x-3 gap-y-2">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="m-0 font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const card = 'flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]';
const grams = (g: number) =>
  `${(g / 1000).toLocaleString('en-NG', { maximumFractionDigits: 2 })} kg`;

function Banners({ trace }: { trace: ReceiptTrace }) {
  const dispute = trace.disputes?.[0];
  const refund = trace.refund;
  return (
    <>
      {dispute !== undefined && (
        <Feedback
          kind="banner"
          tone={
            dispute.status === 'won' ? 'success' : dispute.status === 'lost' ? 'error' : 'warning'
          }
          title={d.dispute.title(naira(dispute.amountKobo))}
          body={
            dispute.status === 'won'
              ? d.dispute.won
              : dispute.status === 'lost' || dispute.status === 'accepted'
                ? d.dispute.lost
                : d.dispute.open(
                    dispute.category ?? d.dispute.noCategory,
                    typeof dispute.evidenceSubmittedAt === 'string'
                      ? `${watDate(dispute.evidenceSubmittedAt)}, ${watTime(dispute.evidenceSubmittedAt)}`
                      : null,
                    watDate(dispute.dueAt),
                  )
          }
        />
      )}
      {refund !== null && refund !== undefined && (
        <Feedback
          kind="alert"
          tone={refund.status === 'declined' ? 'neutral' : 'info'}
          title={d.refundBanner.title(
            d.refundBanner.statuses[refund.status] ?? refund.status,
            naira(refund.amountKobo),
          )}
          body={
            <Link to="/refunds" className="text-link">
              {d.refundBanner.link}
            </Link>
          }
        />
      )}
    </>
  );
}

function ReceiptDetail() {
  const { receiptId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useMinute();
  const trace = useQuery(receiptQuery(receiptId));
  const [refunding, setRefunding] = useState(false);
  const [done, setDone] = useFlash();

  if (trace.isError) {
    if (trace.error instanceof ApiError && trace.error.code === 'SYS-404')
      return (
        <main className="flex flex-col gap-4 px-6 py-5 xl:px-10 xl:py-7">
          <State
            art="receipt"
            title={d.notFound.title}
            body={d.notFound.body}
            action={{
              label: d.notFound.back,
              onClick: () => void navigate({ to: '/receipts' }),
            }}
          />
        </main>
      );
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        <ErrorScreen
          error={trace.error}
          onRetry={() => void trace.refetch()}
          onHome={() => void navigate({ to: '/receipts' })}
        />
      </main>
    );
  }
  if (trace.isPending)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        <span className="t-d-body text-secondary" role="status">
          {d.loading}
        </span>
      </main>
    );

  const t = trace.data;
  const { receipt, order, payment } = t;
  const status = order.status;
  const refundable =
    (REFUNDABLE_ORDER_STATUSES as readonly string[]).includes(order.status) &&
    (t.refund === null || t.refund === undefined || t.refund.status === 'declined');
  const exit = t.exitChecks[0];
  const paidAt = order.paidAt ?? receipt.issuedAt;
  const minutesAfter = (iso: string) =>
    Math.max(0, Math.round((Date.parse(iso) - Date.parse(paidAt)) / 60_000));

  const payRows: [string, ReactNode][] = [
    [
      d.pay.channel,
      typeof payment.cardLast4 === 'string'
        ? d.pay.card(payment.cardBin ?? null, payment.cardLast4)
        : (r.channels[payment.channel] ?? payment.channel),
    ],
    [d.pay.reference, <span className="t-ref">{payment.reference}</span>],
    [d.pay.amount, naira(payment.amountKobo)],
    [
      d.pay.paystackFee,
      typeof payment.paystackFeesKobo === 'number'
        ? naira(payment.paystackFeesKobo)
        : d.pay.notKnown,
    ],
    ...(payment.skipaFeeKobo === undefined
      ? []
      : ([[d.pay.skipaFee, naira(payment.skipaFeeKobo)]] as [string, ReactNode][])),
    [
      d.pay.pos,
      t.posPosting.status === 'posted' && typeof t.posPosting.postedAt === 'string'
        ? d.pay.posted(t.posPosting.posReference ?? '—', watTime(t.posPosting.postedAt))
        : d.pay.posStatus(t.posPosting.status),
    ],
    [
      d.pay.payout,
      t.payout === null || t.payout === undefined
        ? d.pay.payoutLater
        : d.pay.payoutOn(watDate(`${t.payout.date}T12:00:00Z`), naira(t.payout.payoutKobo)),
    ],
  ];

  const exitRows: [string, ReactNode][] =
    exit === undefined
      ? []
      : [
          [
            d.ex.result,
            <>
              {exit.result === null
                ? en.exitLog.results.open
                : (d.ex.results[exit.result] ?? exit.result)}
              {exit.randomCheck === true && ` · ${d.ex.random}`}
            </>,
          ],
          ...((exit.flagReasons ?? []).length > 0
            ? ([
                [
                  d.ex.why,
                  (exit.flagReasons ?? []).map((x) => en.exitLog.reasons[x] ?? x).join(', '),
                ],
              ] as [string, ReactNode][])
            : []),
          [d.ex.checkedBy, exit.checkerName],
          [d.ex.time, d.ex.after(watTime(exit.startedAt), minutesAfter(exit.startedAt))],
          [
            d.ex.weight,
            typeof exit.actualWeightGrams === 'number' &&
            typeof exit.expectedWeightGrams === 'number'
              ? d.ex.weights(grams(exit.expectedWeightGrams), grams(exit.actualWeightGrams))
              : d.ex.notNeeded,
          ],
          [d.ex.notes, exit.notes ?? d.ex.none],
        ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-col gap-[6px]">
        <Breadcrumbs
          items={[{ label: d.crumb, href: '/receipts' }, { label: receipt.receiptNumber }]}
          renderLink={toReceipts}
        />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3">
            <h1 className="t-d-h1 m-0">{receipt.receiptNumber}</h1>
            <StatusChip status={STATUS_CHIP[status]} size="md" label={r.statuses[status]} />
          </div>
          <div className="flex gap-2 max-md:flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              icon="download"
              label={d.print}
              onClick={() => {
                window.print();
              }}
            />
            {refundable && (
              <Button
                variant="secondary"
                size="sm"
                icon="refund"
                label={d.refund}
                onClick={() => {
                  setRefunding(true);
                }}
              />
            )}
          </div>
        </div>
        <span className="t-d-body text-secondary">
          {d.sub(
            naira(receipt.totalKobo),
            receipt.itemCount ?? receipt.items.reduce((n, i) => n + i.quantity, 0),
            receipt.branchName,
            `${watWhen(receipt.issuedAt, now)}${watWhen(receipt.issuedAt, now).includes(':') ? '' : `, ${watTime(receipt.issuedAt)}`}`,
          )}
        </span>
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      <Banners trace={t} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="overflow-hidden rounded-lg border border-subtle bg-surface">
            <div className="flex justify-between gap-3 px-5 py-[14px]">
              <h2 className="t-d-h3 m-0">{d.items}</h2>
              <span className="t-d-caption text-muted">{d.itemsNote}</span>
            </div>
            <table className="t-d-table w-full border-collapse">
              <caption className="sr-only">{d.itemsCaption}</caption>
              <tbody>
                {receipt.items.map((i) => (
                  <tr key={i.id} className="border-t border-subtle">
                    <td className="w-[56px] px-3 py-[10px] text-muted max-md:w-[40px] max-md:pr-0">
                      ×{i.quantity}
                    </td>
                    <td className="px-3 py-[10px]">{i.name}</td>
                    <td className="px-3 py-[10px] text-muted max-[400px]:px-1 max-md:text-[12px]/[16px]">
                      {i.categoryName}
                    </td>
                    <td className="px-3 py-[10px] text-right font-semibold tabular-nums">
                      {naira(i.lineTotalKobo)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-subtle">
                  <td />
                  <td colSpan={2} className="px-3 py-[10px] font-bold">
                    {d.total}
                  </td>
                  <td className="px-3 py-[10px] text-right font-bold tabular-nums">
                    {naira(receipt.totalKobo)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label={d.payment} className={card}>
              <h2 className="t-d-h3 m-0">{d.payment}</h2>
              <Facts rows={payRows} />
            </section>
            <section aria-label={d.exit} className={card}>
              <h2 className="t-d-h3 m-0">{d.exit}</h2>
              {exit === undefined ? (
                <span className="t-d-body text-secondary">{d.noExit}</span>
              ) : (
                <Facts rows={exitRows} />
              )}
            </section>
          </div>
        </div>
        <section aria-label={d.timeline} className={card}>
          <h2 className="t-d-h3 m-0">{d.timeline}</h2>
          <ol aria-label={d.timelineCaption} className="m-0 flex list-none flex-col gap-3 p-0">
            {t.timeline.map((step) => (
              <li
                key={`${step.at}-${step.label}`}
                className="grid grid-cols-[12px_minmax(0,1fr)_auto] items-start gap-3"
              >
                <span aria-hidden className="mt-[6px] size-[10px] rounded-full bg-brand-primary" />
                <span className="flex flex-col">
                  <b className="t-d-label">{step.label}</b>
                  <span className="t-d-caption text-secondary">{step.actor}</span>
                </span>
                <span className="t-d-caption tabular-nums text-muted">
                  {watWhen(step.at, now).includes(':')
                    ? watTime(step.at)
                    : `${watDate(step.at)} ${watTime(step.at)}`}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
      {refunding && (
        <RefundDialog
          orderId={order.id}
          receipt={receipt.receiptNumber}
          amountKobo={receipt.totalKobo}
          initialReason="other"
          onClose={() => {
            setRefunding(false);
          }}
          onDone={() => {
            setRefunding(false);
            setDone(d.refundStarted(receipt.receiptNumber));
            void queryClient.invalidateQueries({ queryKey: ['store', 'receipts'] });
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/receipts/$receiptId')({
  component: ReceiptDetail,
});
