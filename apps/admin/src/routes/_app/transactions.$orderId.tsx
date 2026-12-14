// One order, check-in to payout (SA-Transactions trace, PRD 11.3, SA-06): the check-in (entry,
// device, app version) and cart, its state history with who did what and each step's request ID,
// the exit check, the POS posting and the payout with its settlement, in one list, oldest first;
// beside it Paystack, the POS, the basket, and any refund or chargeback (gap 83).
import { ApiError } from '@skipa/api-client';
import {
  Breadcrumbs,
  Button,
  cx,
  Icon,
  SkeletonRows,
  State,
  StatusChip,
  type Glyph,
  type RenderLink,
} from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  STATUS_CHIP,
  traceQuery,
  type OrderTrace,
} from '../../features/transactions/transactions.ts';
import { en } from '../../i18n/en.ts';
import { calendarDate, naira, watDate, watTime } from '../../lib/format.ts';

const t = en.trace;

const link: RenderLink = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>
    {children}
  </Link>
);

interface Step {
  /** Sorts the list; a payout has a day only. */
  at: string;
  when: string;
  label: string;
  detail: string;
  glyph: Glyph;
  tone: 'done' | 'pending' | 'bad' | 'info';
  /** The API request behind it, for the logs. */
  requestId?: string | null;
}

const GLYPH: Record<string, Glyph> = {
  'Order created': 'receipt',
  'Payment started': 'clock',
  Paid: 'check',
  'Walked out': 'exit',
  'Refund requested': 'refund',
  'Refund waiting for head office': 'clock',
  Refunded: 'refund',
  'Chargeback opened': 'alert',
  'Chargeback won': 'check',
  'Chargeback lost': 'close',
};

const TONE_OF = (label: string): Step['tone'] =>
  label === 'Payment started' || label.startsWith('Refund waiting')
    ? 'pending'
    : label.startsWith('Chargeback opened') || label === 'Chargeback lost'
      ? 'bad'
      : label.startsWith('Refund')
        ? 'info'
        : 'done';

const stamp = (iso: string) => `${watDate(iso)} ${watTime(iso)}`;

/** Everything that happened, oldest first: check-in, cart, the API's timeline, exits, POS, payout. */
function journey(trace: OrderTrace): Step[] {
  const before: Step[] = [];
  const checkIn = trace.checkIn ?? null;
  if (checkIn !== null)
    before.push({
      at: checkIn.at,
      when: stamp(checkIn.at),
      label: t.steps.checkInLabel,
      detail: t.steps.checkIn(
        t.steps.entryPoints[checkIn.entryPoint] ?? checkIn.entryPoint,
        checkIn.device,
        checkIn.appVersion,
        checkIn.branchName,
      ),
      glyph: 'scan',
      tone: 'done',
    });
  const cart = trace.cart ?? null;
  if (cart !== null) {
    // The cart ends as the order is made: just before it, so it sorts first.
    const at = new Date(Date.parse(trace.order.createdAt) - 1).toISOString();
    before.push({
      at,
      when: stamp(trace.order.createdAt),
      label: t.steps.cartLabel,
      detail: t.steps.cart(cart.items, cart.minutes),
      glyph: 'cart',
      tone: 'done',
    });
  }
  const steps: Step[] = trace.timeline
    // The exit check below says more than "Walked out".
    .filter((s) => !(s.label === 'Walked out' && trace.exitChecks.length > 0))
    .map((s) => ({
      at: s.at,
      when: stamp(s.at),
      label: s.label,
      detail: s.actor,
      glyph: GLYPH[s.label] ?? 'info',
      tone: TONE_OF(s.label),
      requestId: s.requestId ?? null,
    }));
  steps.push(...before);
  for (const c of trace.exitChecks) {
    const at = c.completedAt ?? c.startedAt;
    const bad = c.result === 'mismatch' || c.result === 'invalid';
    steps.push({
      at,
      when: stamp(at),
      label: t.steps.exitLabel,
      detail: t.steps.exitCheck(
        c.checkerName,
        t.exitResults[c.result ?? 'clear'] ?? c.result ?? '',
      ),
      glyph: 'exit',
      tone: bad ? 'bad' : 'done',
    });
  }
  const p = trace.posPosting;
  if (typeof p.postedAt === 'string')
    steps.push({
      at: p.postedAt,
      when: stamp(p.postedAt),
      label: t.pos.states.posted ?? 'Posted',
      detail: t.steps.posted(p.posReference ?? '—'),
      glyph: 'refresh',
      tone: 'done',
    });
  if (trace.payout !== null && trace.payout !== undefined)
    steps.push({
      at: `${trace.payout.date}T23:59:59+01:00`,
      when: calendarDate(trace.payout.date),
      label: t.paystack.payout,
      detail:
        typeof trace.payout.batchKobo === 'number'
          ? t.steps.settledIn(naira(trace.payout.payoutKobo), naira(trace.payout.batchKobo))
          : t.steps.settled(naira(trace.payout.payoutKobo)),
      glyph: 'card',
      tone: 'done',
    });
  return steps.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const DOT: Record<Step['tone'], string> = {
  done: 'bg-status-success',
  pending: 'bg-status-pending',
  bad: 'bg-status-error',
  info: 'bg-status-info',
};

function Card({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]"
    >
      <h2 className="t-d-h3 m-0">{title}</h2>
      <dl className="t-d-body m-0 grid grid-cols-[116px_minmax(0,1fr)] gap-x-3 gap-y-2">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="m-0 font-medium">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function TracePage({ trace }: { trace: OrderTrace }) {
  const [copied, setCopied] = useState(false);
  const r = trace.receipt;
  const pay = trace.payment;
  const steps = journey(trace);
  const store = `${r.store.displayName} ${r.branchName}`;
  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <Breadcrumbs
        renderLink={link}
        items={[{ label: t.crumb, href: '/transactions' }, { label: r.receiptNumber }]}
      />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="t-d-h1 m-0">{r.receiptNumber}</h1>
            <StatusChip status={STATUS_CHIP[trace.order.status]} size="md" />
          </div>
          <span className="t-d-body text-secondary">
            {t.sub(store, naira(r.totalKobo), r.paymentMethod)}
            {typeof trace.requestId === 'string' && (
              <>
                {' · '}
                <span>{t.requestId(trace.requestId)}</span>
              </>
            )}
          </span>
        </div>
        {pay.reference !== '' && (
          <Button
            variant="secondary"
            size="sm"
            icon="copy"
            label={copied ? t.copied : t.copyRef}
            onClick={() => {
              void navigator.clipboard.writeText(pay.reference).then(() => {
                setCopied(true);
              });
            }}
          />
        )}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-6">
          <section
            aria-labelledby="journey-title"
            className="flex flex-col gap-[10px] rounded-lg border border-subtle bg-surface px-[22px] py-[18px]"
          >
            <h2 id="journey-title" className="t-d-h3 m-0 mb-[6px]">
              {t.journey}
            </h2>
            <ol aria-label={t.journeyCaption} className="m-0 list-none p-0">
              {steps.map((s, i) => (
                <li
                  key={`${s.at}-${s.label}`}
                  className="grid grid-cols-[24px_150px_minmax(0,1fr)] gap-[14px] max-md:grid-cols-[24px_minmax(0,1fr)] max-md:gap-y-0 md:grid-cols-[24px_150px_minmax(0,1fr)_150px]"
                >
                  <span
                    aria-hidden
                    className="flex flex-col items-center self-stretch max-md:row-span-3"
                  >
                    <span
                      className={cx(
                        'flex size-[24px] flex-none items-center justify-center rounded-full text-(--white)',
                        DOT[s.tone],
                      )}
                    >
                      <Icon glyph={s.glyph} size={14} />
                    </span>
                    {i < steps.length - 1 && <span className="w-[2px] flex-1 bg-(--sand-300)" />}
                  </span>
                  <b className="t-d-label pt-[3px]">{s.label}</b>
                  <span className="t-d-body flex flex-col pt-[3px] pb-[14px] text-secondary max-md:pb-0">
                    {s.detail}
                    {typeof s.requestId === 'string' && (
                      <span className="t-d-caption text-muted">{s.requestId}</span>
                    )}
                  </span>
                  <span className="t-d-caption pt-1 text-right text-muted [font-variant-numeric:tabular-nums] max-md:col-start-2 max-md:pb-4 max-md:text-left">
                    {s.when}
                  </span>
                </li>
              ))}
            </ol>
          </section>
          <section
            aria-label={t.items.title(r.itemCount ?? r.items.length)}
            className="flex flex-col gap-2 rounded-lg border border-subtle bg-surface px-[22px] py-[18px]"
          >
            <h2 className="t-d-h3 m-0">{t.items.title(r.itemCount ?? r.items.length)}</h2>
            <ul className="t-d-body m-0 flex list-none flex-col gap-1 p-0">
              {r.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-3">
                  <span>
                    {item.quantity} × {item.name}
                  </span>
                  <span>{naira(item.lineTotalKobo)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-3 border-t border-subtle pt-2 font-semibold">
                <span>{t.items.total}</span>
                <span>{naira(r.totalKobo)}</span>
              </li>
            </ul>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          <Card
            title={t.paystack.title}
            rows={[
              [t.paystack.reference, <span className="t-ref">{pay.reference || '—'}</span>],
              [
                t.paystack.channel,
                typeof pay.cardLast4 === 'string'
                  ? `${r.paymentMethod} · ${t.paystack.card(pay.cardBin ?? null, pay.cardLast4)}`
                  : r.paymentMethod,
              ],
              [t.paystack.amount, naira(pay.amountKobo)],
              ...(typeof pay.paystackFeesKobo === 'number'
                ? [[t.paystack.fee, naira(pay.paystackFeesKobo)] as [string, string]]
                : []),
              [t.paystack.skipaFee, naira(pay.skipaFeeKobo ?? 0)],
              [
                t.paystack.payout,
                trace.payout === null || trace.payout === undefined
                  ? t.paystack.payoutLater
                  : t.paystack.payoutOn(
                      calendarDate(trace.payout.date),
                      naira(trace.payout.payoutKobo),
                    ),
              ],
              ...(trace.payout !== null &&
              trace.payout !== undefined &&
              typeof trace.payout.batchKobo === 'number'
                ? [
                    [
                      t.paystack.batch,
                      t.paystack.batchOn(
                        naira(trace.payout.batchKobo),
                        calendarDate(trace.payout.settledOn ?? trace.payout.date),
                      ),
                    ] as [string, string],
                  ]
                : []),
            ]}
          />
          <Card
            title={t.pos.title}
            rows={[
              [t.pos.status, t.pos.states[trace.posPosting.status] ?? trace.posPosting.status],
              ...(typeof trace.posPosting.posReference === 'string'
                ? [[t.pos.sale, trace.posPosting.posReference] as [string, string]]
                : []),
              ...(typeof trace.posPosting.postedAt === 'string'
                ? [[t.pos.postedAt, stamp(trace.posPosting.postedAt)] as [string, string]]
                : []),
            ]}
          />
          {trace.refund !== null && trace.refund !== undefined && (
            <Card
              title={t.refund.title}
              rows={[
                [t.refund.amount, naira(trace.refund.amountKobo)],
                [t.refund.status, t.refund.states[trace.refund.status] ?? trace.refund.status],
                [t.refund.reason, trace.refund.reason],
              ]}
            />
          )}
          {(trace.disputes ?? []).map((d) => (
            <Card
              key={d.id}
              title={t.dispute.title}
              rows={[
                [
                  t.dispute.amount,
                  `${naira(d.amountKobo)} · ${t.dispute.states[d.status] ?? d.status}`,
                ],
                ...(d.reference === undefined
                  ? []
                  : [
                      [t.dispute.reference, <span className="t-ref">{d.reference}</span>] as [
                        string,
                        ReactNode,
                      ],
                    ]),
                typeof d.resolvedAt === 'string'
                  ? ([t.dispute.decided, stamp(d.resolvedAt)] as [string, string])
                  : ([t.dispute.due, stamp(d.dueAt)] as [string, string]),
                ...(d.liability === undefined
                  ? []
                  : [
                      [t.dispute.liability, t.dispute.liabilities[d.liability] ?? d.liability] as [
                        string,
                        string,
                      ],
                    ]),
              ]}
            />
          ))}
        </aside>
      </div>
    </main>
  );
}

function Trace() {
  const { orderId } = Route.useParams();
  const navigate = useNavigate();
  const trace = useQuery(traceQuery(orderId));
  if (trace.isPending)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        <SkeletonRows rows={8} label={t.loading} />
      </main>
    );
  if (trace.isError)
    return (
      <main className="px-6 py-5 xl:px-10 xl:py-7">
        {trace.error instanceof ApiError && trace.error.code === 'SYS-404' ? (
          <State
            art="receipt"
            title={t.notFound}
            body={t.notFoundBody}
            action={{ label: t.back, onClick: () => void navigate({ to: '/transactions' }) }}
          />
        ) : (
          <ErrorScreen
            error={trace.error}
            onRetry={() => void trace.refetch()}
            onHome={() => void navigate({ to: '/' })}
          />
        )}
      </main>
    );
  return <TracePage trace={trace.data} />;
}

export const Route = createFileRoute('/_app/transactions/$orderId')({ component: Trace });
