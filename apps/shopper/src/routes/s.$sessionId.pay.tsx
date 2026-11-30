// Choose how to pay (SH-F04 04.1–04.2, 04.6; SH-17, PY-01, PY-11, NF-05). Pay creates the order and
// a payment attempt, each with an Idempotency-Key: a double tap joins the request in flight, so one
// tap = one request = one key (8.5 AC). Paystack's window then takes over; whatever it says, the
// next screen is Confirming, never a receipt (brief §2). Closing it keeps the order to pay later.
import {
  ApiError,
  idempotencyHeader,
  idempotentAction,
  unwrap,
  type IdempotentAction,
  type Schema,
} from '@skipa/api-client';
import { Button, Feedback, PayMethod, PayStatus, type PayChannel } from '@skipa/ui';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';

import { api } from '../api.ts';
import { payable, totals } from '../features/cart/cart-model.ts';
import { openCart, syncCart, useCart } from '../features/cart/cart-store.ts';
import { useStoreSession } from '../features/entry/useStoreSession.tsx';
import { PayFrame } from '../features/pay/PayFrame.tsx';
import { openPaystack } from '../features/pay/paystack.ts';
import {
  cartSignature,
  clearPendingOrder,
  pendingOrder,
  savePendingOrder,
} from '../features/pay/pending-order.ts';
import { en } from '../i18n/en.ts';
import { naira } from '../lib/format.ts';
import { useOnline } from '../lib/online.ts';
import { sessionQrCode, type ShoppingSession } from '../lib/visits.ts';

type Attempt = Schema<'PaymentAttempt'>;
type Notice = 'returned' | 'blocked' | 'prices' | 'offline' | null;

const CHANNELS: PayChannel[] = ['card', 'bank_transfer', 'ussd'];

function PayScreen({ session }: { session: ShoppingSession }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { sessionId, branch } = session;
  const state = useCart(sessionId);
  const offered = session.paymentChannels;
  const [channel, setChannel] = useState<PayChannel | null>(
    CHANNELS.find((c) => offered.includes(c)) ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);

  useEffect(() => {
    void openCart(sessionId, branch.branchId, sessionQrCode(sessionId));
  }, [sessionId, branch.branchId]);

  const lines = useMemo(() => payable(state.lines, state.quote), [state.lines, state.quote]);
  const t = totals(state.lines, state.quote);
  const signature = cartSignature(lines);

  // One key per order: a new cart (different lines) is a new order, with a new key.
  const orderAction = useMemo(
    () =>
      idempotentAction((key) =>
        unwrap(
          api.POST('/v1/orders', {
            params: { header: idempotencyHeader(key) },
            body: {
              sessionId,
              items: lines.map((l) => ({
                productId: l.productId,
                quantity: l.quantity,
                expectedUnitPriceKobo: l.unitPriceKobo,
              })),
              channel: channel ?? 'card',
            },
          }),
        ),
      ),
    // The channel is sent again on each payment attempt; the order only depends on the lines.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, sessionId],
  );

  // What the Pay action reads when it runs: always this render's cart and channel.
  const live = useRef({ orderAction, signature, channel });
  useEffect(() => {
    live.current = { orderAction, signature, channel };
  });

  // One key per tap on Pay; a retry after a dropped connection reuses it. Made on the first tap.
  const attemptRef = useRef<IdempotentAction<{ orderId: string; attempt: Attempt }> | null>(null);
  const makeAttempt = () =>
    idempotentAction(async (key) => {
      const now = live.current;
      // An order already made from these exact lines (Paystack closed, or failed) is paid again.
      const saved = pendingOrder();
      let id =
        saved !== null && saved.sessionId === sessionId && saved.signature === now.signature
          ? saved.orderId
          : null;
      if (id === null) {
        const order = await now.orderAction.run();
        id = order.id;
        savePendingOrder({
          orderId: id,
          sessionId,
          branchId: branch.branchId,
          totalKobo: order.totalKobo,
          signature: now.signature,
        });
      }
      const attempt = await unwrap(
        api.POST('/v1/orders/{orderId}/payment-attempts', {
          params: { path: { orderId: id }, header: idempotencyHeader(key) },
          body: { channel: now.channel ?? 'card' },
        }),
      );
      return { orderId: id, attempt };
    });

  const confirming = (id: string) =>
    void navigate({ to: '/orders/$orderId/confirming', params: { orderId: id } });

  async function pay(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    attemptRef.current ??= makeAttempt();
    const attemptAction = attemptRef.current;
    let result;
    try {
      result = await attemptAction.run();
    } catch (error) {
      setBusy(false);
      if (!(error instanceof ApiError) || error.kind === 'network') {
        setNotice('offline');
        return;
      }
      // The attempt failed for good: the next tap is a new action with a new key.
      attemptAction.reset();
      if (error.code === 'PAY-001') setUnavailable(true);
      else if (error.code === 'CART-006' || error.code === 'CART-004') {
        orderAction.reset();
        const saved = pendingOrder();
        if (saved !== null) clearPendingOrder(saved.orderId);
        await syncCart(sessionId).catch(() => undefined);
        setNotice('prices');
      } else if (error.code === 'CART-002' || error.code === 'CART-001')
        void navigate({ to: '/s/$sessionId/cart', params: { sessionId } });
      else setNotice('offline');
      return;
    }
    attemptAction.reset();
    const { attempt } = result;
    setRedirectUrl(attempt.authorizationUrl);
    await openPaystack(
      {
        accessCode: attempt.accessCode,
        amountKobo: attempt.amountKobo,
        reference: attempt.reference,
      },
      {
        onSuccess: () => {
          confirming(result.orderId);
        },
        onCancel: () => {
          setBusy(false);
          setNotice('returned');
        },
        onError: () => {
          setBusy(false);
          setNotice('blocked');
        },
      },
    ).catch(() => {
      setBusy(false);
      setNotice('blocked');
    });
  }

  const back = () => void navigate({ to: '/s/$sessionId/cart', params: { sessionId } });

  if (unavailable)
    return (
      <PayFrame brand={branch.brand} branchName={branch.branchName}>
        <PayStatus
          state="unavailable"
          chip={en.payStatus.unavailableChip}
          title={en.payStatus.unavailableTitle}
          amount={naira(t.totalKobo)}
          body={en.payStatus.unavailableBody}
          primary={{ label: en.payStatus.toTill, onClick: back }}
        />
      </PayFrame>
    );

  if (state.loaded && lines.length === 0)
    return <Navigate to="/s/$sessionId/cart" params={{ sessionId }} replace />;

  const methodWord = channel === null ? '' : en.pay.methodWord[channel];
  return (
    <PayFrame
      brand={branch.brand}
      branchName={branch.branchName}
      onBack={back}
      help={{
        screen: 'pay',
        store: {
          branchId: branch.branchId,
          storeName: branch.storeName,
          branchName: branch.branchName,
        },
      }}
    >
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-baseline justify-between border-b border-subtle pb-3">
          <span className="t-body text-secondary">
            {en.pay.summary(en.cart.items(t.itemCount))}
          </span>
          <span className="t-money-lg">{naira(t.totalKobo)}</span>
        </div>
        {notice === 'blocked' && redirectUrl !== null && (
          <Feedback
            kind="alert"
            tone="warning"
            title={en.pay.blockedTitle}
            body={en.pay.blockedBody}
            action={{
              label: en.pay.openPaystack,
              onClick: () => {
                window.location.assign(redirectUrl);
              },
            }}
          />
        )}
        {notice === 'returned' && (
          <Feedback
            kind="alert"
            tone="info"
            title={en.pay.returnedTitle}
            body={en.pay.returnedBody}
          />
        )}
        {notice === 'prices' && (
          <Feedback
            kind="alert"
            tone="warning"
            title={en.pay.pricesChanged}
            action={{ label: en.pay.checkCart, onClick: back }}
          />
        )}
        {(notice === 'offline' || !online) && (
          <Feedback kind="alert" tone="info" title={en.pay.offline} />
        )}
        <PayMethod
          value={channel}
          onChange={setChannel}
          legend={en.pay.legend}
          note={en.pay.secure}
          options={CHANNELS.map((c) => ({
            value: c,
            title:
              c === 'card' ? en.pay.card : c === 'bank_transfer' ? en.pay.transfer : en.pay.ussd,
            description: !offered.includes(c)
              ? en.pay.notHere
              : c === 'card'
                ? en.pay.cardBody
                : c === 'bank_transfer'
                  ? en.pay.transferBody
                  : en.pay.ussdBody,
            disabled: !offered.includes(c),
          }))}
        />
        <div className="mt-auto flex flex-col gap-2">
          <Button
            variant="pay"
            size="lg"
            full
            label={en.pay.payBy(naira(t.totalKobo), methodWord)}
            loading={busy}
            loadingLabel={en.pay.opening}
            disabled={channel === null || !online || lines.length === 0}
            onClick={() => void pay()}
          />
          <span className="t-caption text-center text-muted">{en.pay.finishOnPaystack}</span>
        </div>
      </main>
    </PayFrame>
  );
}

function Pay() {
  const session = useStoreSession();
  if (session === null) return <Navigate to="/" replace />;
  return <PayScreen session={session} />;
}

export const Route = createFileRoute('/s/$sessionId/pay')({ component: Pay });
