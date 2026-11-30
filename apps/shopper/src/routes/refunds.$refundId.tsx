// Refund status (SH-F07, SH-32, AD-07): requested, waiting for head office, approved, declined, paid.
// The store pays the shopper back itself; "Paid" means a manager recorded that payment, with how
// and when. No SMS updates (AD-03): each step shows here and in the Support tab.
import { unwrap, type Schema } from '@skipa/api-client';
import { formatWatDate, formatWatTime } from '@skipa/domain/time';
import { Button, cx, Icon, State, StatusChip, type Glyph, type Status } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { api } from '../api.ts';
import { PayFrame } from '../features/pay/PayFrame.tsx';
import { shopDb } from '../features/scan/shop-db.ts';
import { en } from '../i18n/en.ts';
import { naira, whenShort } from '../lib/format.ts';

type Refund = Schema<'Refund'>;
type RefundStatus = Refund['status'];

const CHIP: Record<RefundStatus, Status> = {
  requested: 'refund-requested',
  awaiting_head_office: 'refund-pending-ho',
  approved: 'approved',
  declined: 'declined',
  paid: 'refunded',
};
const HERO: Record<RefundStatus, { glyph: Glyph; cls: string }> = {
  requested: { glyph: 'clock', cls: 'bg-status-pending text-status-on-pending' },
  awaiting_head_office: { glyph: 'clock', cls: 'bg-status-pending text-status-on-pending' },
  approved: { glyph: 'check', cls: 'bg-status-success text-status-on-success' },
  declined: { glyph: 'close', cls: 'bg-status-error text-status-on-error' },
  paid: { glyph: 'refund', cls: 'bg-status-success text-status-on-success' },
};

type StepState = 'done' | 'now' | 'next' | 'no';
const DOT: Record<StepState, { glyph: Glyph; cls: string }> = {
  done: { glyph: 'check', cls: 'bg-status-success text-status-on-success' },
  now: { glyph: 'clock', cls: 'bg-status-pending text-status-on-pending' },
  next: { glyph: 'more', cls: 'bg-(--sand-400) text-primary' },
  no: { glyph: 'close', cls: 'bg-status-error text-status-on-error' },
};

function steps(r: Refund): { state: StepState; title: string; detail: string }[] {
  const s = en.refund.steps;
  const requested = {
    state: 'done' as const,
    title: s.requested,
    detail: `${whenShort(r.createdAt)} · ${en.refund.reasons[r.reason as keyof typeof en.refund.reasons]}`,
  };
  const payBack = { title: s.payBack, detail: s.payBackWhen };
  switch (r.status) {
    case 'requested':
      return [
        requested,
        { state: 'now', title: s.reviewing, detail: s.reviewingWhen },
        { state: 'next', ...payBack },
      ];
    case 'awaiting_head_office':
      return [
        requested,
        { state: 'now', title: s.headOffice, detail: s.headOfficeWhen },
        { state: 'next', ...payBack },
      ];
    case 'approved':
      return [
        requested,
        { state: 'done', title: s.approved, detail: '' },
        { state: 'now', ...payBack },
      ];
    case 'declined':
      return [requested, { state: 'no', title: s.declined, detail: '' }];
    case 'paid':
      return [
        requested,
        { state: 'done', title: s.approved, detail: '' },
        {
          state: 'done',
          title: s.paid,
          detail: [
            typeof r.paidAt === 'string' ? whenShort(r.paidAt) : '',
            typeof r.recordedByName === 'string' ? s.by(r.recordedByName) : '',
          ]
            .filter((x) => x !== '')
            .join(' · '),
        },
      ];
  }
}

function body(r: Refund, store: string): string {
  const amount = naira(r.amountKobo);
  switch (r.status) {
    case 'requested':
    case 'awaiting_head_office':
      return en.refund.statusBody[r.status](store);
    case 'approved':
      return en.refund.statusBody.approved(store, amount);
    case 'declined':
      return en.refund.statusBody.declined(store, r.declineReason ?? '');
    case 'paid': {
      const how = typeof r.paymentMethod === 'string' ? en.refund.method[r.paymentMethod] : '';
      const when =
        typeof r.paidAt === 'string'
          ? `${formatWatDate(new Date(r.paidAt))}, ${formatWatTime(new Date(r.paidAt))}`
          : '';
      return en.refund.statusBody.paid(amount, how, when).replace(/ {2,}/g, ' ');
    }
  }
}

function RefundStatusScreen() {
  const { refundId } = Route.useParams();
  const navigate = useNavigate();
  const refund = useQuery({
    queryKey: ['refund', refundId],
    queryFn: () => unwrap(api.GET('/v1/me/refunds/{refundId}', { params: { path: { refundId } } })),
    refetchInterval: (q) =>
      q.state.data?.status === 'paid' || q.state.data?.status === 'declined' ? false : 30_000,
  });
  const r = refund.data;
  // The refund names no store: its receipt on the phone has the store's name and logo.
  const local = useQuery({
    queryKey: ['receipt-for-order', r?.orderId],
    queryFn: async () =>
      (
        await shopDb()
          .receipts.where('orderId')
          .equals(r?.orderId ?? '')
          .first()
      )?.receipt ?? null,
    enabled: r !== undefined,
    networkMode: 'always',
  });
  const home = () => void navigate({ to: '/' });
  if (r === undefined)
    return (
      <PayFrame brand={null} onBack={home}>
        <main className="flex flex-1 flex-col justify-center">
          {refund.isError && (
            <State
              art="error"
              title={en.refund.notFound}
              body=""
              action={{ label: en.common.goHome, onClick: home }}
            />
          )}
        </main>
      </PayFrame>
    );

  const receipt = local.data ?? null;
  const store = receipt?.store.displayName ?? en.refund.theStore;
  const hero = HERO[r.status];
  const back =
    receipt === null
      ? home
      : () => void navigate({ to: '/receipts/$receiptId', params: { receiptId: receipt.id } });
  return (
    <PayFrame
      brand={receipt?.store ?? null}
      {...(receipt === null ? {} : { branchName: receipt.branchName })}
      onBack={back}
    >
      <main className="flex flex-1 flex-col gap-[14px] overflow-y-auto bg-page p-4">
        <div className="flex flex-col items-center gap-3 pt-4 pb-1 text-center">
          <span
            className={cx('flex size-[72px] items-center justify-center rounded-full', hero.cls)}
          >
            <Icon glyph={hero.glyph} size={40} />
          </span>
          <StatusChip status={CHIP[r.status]} label={en.refund.chip[r.status]} />
          <h1 className="t-h1 m-0">{en.refund.statusTitle[r.status]}</h1>
          <p className="t-body m-0 text-secondary">{body(r, store)}</p>
        </div>
        <ol className="m-0 flex list-none flex-col gap-3 rounded-lg border border-subtle bg-surface px-4 py-[14px]">
          {steps(r).map((st) => (
            <li key={st.title} className="flex items-start gap-3">
              <span
                className={cx(
                  'flex size-[24px] flex-none items-center justify-center rounded-full',
                  DOT[st.state].cls,
                )}
              >
                <Icon glyph={DOT[st.state].glyph} size={14} />
              </span>
              <span className="flex flex-col">
                <span className={cx('t-body-strong', st.state === 'next' && 'text-muted')}>
                  {st.title}
                </span>
                {st.detail !== '' && <span className="t-caption text-muted">{st.detail}</span>}
              </span>
            </li>
          ))}
        </ol>
        <p className="t-caption m-0 text-muted">{en.refund.howPaid}</p>
      </main>
      <div className="flex flex-col gap-2 bg-page p-4">
        {typeof r.ticketId === 'string' && r.status !== 'paid' && (
          <Button
            variant={r.status === 'declined' ? 'primary' : 'secondary'}
            size="lg"
            full
            icon="support"
            label={en.help.messageStore}
            onClick={() => {
              if (typeof r.ticketId === 'string')
                void navigate({ to: '/support/$ticketId', params: { ticketId: r.ticketId } });
            }}
          />
        )}
        <Button
          variant={r.status === 'declined' ? 'tertiary' : 'secondary'}
          size="lg"
          full
          label={receipt === null ? en.common.goHome : en.refund.backToReceipt}
          onClick={back}
        />
      </div>
    </PayFrame>
  );
}

export const Route = createFileRoute('/refunds/$refundId')({ component: RefundStatusScreen });
