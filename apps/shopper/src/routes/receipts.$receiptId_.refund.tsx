// Request a refund (SH-F07, SH-22, AD-07): always for the whole order. The store pays the shopper
// back itself, so the screen says how, and warns never to share card details. The request carries
// a clientRequestId and an Idempotency-Key, so a double tap or a resend after a dropped connection
// creates one request. With no signal it is kept on the phone and sent later (brief §10).
import {
  ApiError,
  idempotencyHeader,
  idempotentAction,
  unwrap,
  type IdempotentAction,
  type Schema,
} from '@skipa/api-client';
import { Button, Feedback, RadioGroup, State, TextArea, TextField } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';

import { api } from '../api.ts';
import { queueRefund } from '../features/outbox/mutations.ts';
import { PayFrame } from '../features/pay/PayFrame.tsx';
import { receiptQuery } from '../features/receipt/receipt-cache.ts';
import { en } from '../i18n/en.ts';
import { naira } from '../lib/format.ts';
import { useSession } from '../session.tsx';

type Reason = Schema<'RefundRequest'>['reason'];
const REASONS = Object.keys(en.refund.reasons) as Reason[];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Problem = 'reason' | 'email' | 'failed' | 'already' | null;

function RefundRequest() {
  const { receiptId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { shopper } = useSession();
  const receipt = useQuery(receiptQuery(receiptId));
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  const [queued, setQueued] = useState(false);
  // One request per form: the same clientRequestId and key on every send (double tap, retry).
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const action = useRef<IdempotentAction<Schema<'Refund'>> | null>(null);

  const r = receipt.data?.receipt;
  // The order says which branch, so Need help can reach that store's team (online only).
  const order = useQuery({
    queryKey: ['order', r?.orderId],
    queryFn: () =>
      unwrap(api.GET('/v1/orders/{orderId}', { params: { path: { orderId: r?.orderId ?? '' } } })),
    enabled: r !== undefined,
    staleTime: 60_000,
  });
  const back = () => void navigate({ to: '/receipts/$receiptId', params: { receiptId } });
  if (r === undefined)
    return (
      <PayFrame brand={null} onBack={back}>
        <main className="flex flex-1 flex-col justify-center">
          {receipt.isError && <State art="error" title={en.receipt.notFound} body="" />}
        </main>
      </PayFrame>
    );

  const guest = shopper === null;
  const send = async () => {
    if (reason === null) {
      setProblem('reason');
      return;
    }
    if (guest && email.trim() !== '' && !EMAIL.test(email.trim())) {
      setProblem('email');
      return;
    }
    setProblem(null);
    const body: Schema<'RefundRequest'> = {
      reason,
      clientRequestId,
      ...(note.trim() === '' ? {} : { note: note.trim() }),
      ...(guest && email.trim() !== '' ? { contactEmail: email.trim() } : {}),
    };
    action.current ??= idempotentAction((key) =>
      unwrap(
        api.POST('/v1/receipts/{receiptId}/refund-requests', {
          params: { path: { receiptId }, header: idempotencyHeader(key) },
          body,
        }),
      ),
    );
    const run = action.current;
    setBusy(true);
    try {
      const refund = await run.run();
      void queryClient.invalidateQueries({ queryKey: ['receipt', receiptId] });
      void navigate({ to: '/refunds/$refundId', params: { refundId: refund.id }, replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'api') {
        setProblem(error.code === 'SYS-409' ? 'already' : 'failed');
        return;
      }
      // No signal: keep it, with the same key, and send it later.
      await queueRefund(receiptId, body, run.key).catch(() => undefined);
      void queryClient.invalidateQueries({ queryKey: ['refund-waiting', receiptId] });
      setQueued(true);
    } finally {
      setBusy(false);
    }
  };

  const items = r.itemCount ?? r.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <PayFrame
      brand={r.store}
      branchName={r.branchName}
      onBack={back}
      help={{
        screen: 'refund',
        store:
          order.data === undefined
            ? null
            : {
                branchId: order.data.branchId,
                storeName: r.store.displayName,
                branchName: r.branchName,
              },
        order: {
          id: r.orderId,
          number: order.data?.orderNumber ?? r.receiptNumber,
          totalKobo: r.totalKobo,
        },
      }}
    >
      <main className="flex flex-1 flex-col gap-[14px] overflow-y-auto bg-page p-4">
        <h1 className="t-h1 m-0">{en.refund.title}</h1>
        <div className="flex items-baseline justify-between rounded-md border border-subtle bg-surface px-[14px] py-3">
          <span className="flex flex-col">
            <span className="t-ref text-[13px]">{r.receiptNumber}</span>
            <span className="t-caption text-muted">
              {en.refund.wholeOrder(en.cart.items(items))}
            </span>
          </span>
          <span className="t-money">{naira(r.totalKobo)}</span>
        </div>
        {queued ? (
          <Feedback kind="alert" tone="info" title={en.refund.offlineQueued} />
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <span className="t-label" id="refund-reason">
                {en.refund.reasonLegend}
              </span>
              <RadioGroup
                label={en.refund.reasonLegend}
                value={reason ?? undefined}
                onValueChange={(v) => {
                  setReason(v as Reason);
                  setProblem(null);
                }}
                options={REASONS.map((v) => ({ value: v, label: en.refund.reasons[v] }))}
              />
              {problem === 'reason' && (
                <p role="alert" className="t-caption m-0 text-status-error-text">
                  {en.refund.chooseReason}
                </p>
              )}
            </div>
            <TextArea
              label={en.refund.noteLabel}
              optional
              maxLength={1000}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
            {guest && (
              <TextField
                kind="email"
                label={en.refund.emailLabel}
                hint={en.refund.emailHint}
                optional
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setProblem(null);
                }}
                {...(problem === 'email' ? { error: en.receipt.emailInvalid } : {})}
              />
            )}
            <p className="t-caption m-0 text-muted">{en.refund.howPaid}</p>
            {problem === 'failed' && (
              <Feedback kind="alert" tone="error" title={en.refund.failed} />
            )}
            {problem === 'already' && (
              <Feedback kind="alert" tone="info" title={en.refund.already} />
            )}
          </>
        )}
      </main>
      <div className="bg-page p-4">
        {queued ? (
          <Button
            variant="secondary"
            size="lg"
            full
            label={en.refund.backToReceipt}
            onClick={back}
          />
        ) : (
          <Button
            size="lg"
            full
            label={en.refund.send}
            loading={busy}
            onClick={() => void send()}
          />
        )}
      </div>
    </PayFrame>
  );
}

export const Route = createFileRoute('/receipts/$receiptId_/refund')({ component: RefundRequest });
