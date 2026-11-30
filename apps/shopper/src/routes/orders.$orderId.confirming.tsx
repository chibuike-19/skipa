// Confirming payment (SH-F04 04.3–04.5; SH-18, SH-19, PY-03, PAY-007): the order is followed by SSE
// on `order:<id>` and polled every 3 s, and "Payment confirmed" appears only when the API says the
// order is Paid and its receipt exists (brief §2). After 2 minutes the copy says to wait, never to
// pay again. The order ID is in the URL, so this works after Paystack's redirect or a reload.
import { subscribeRealtime, unwrap, type Schema } from '@skipa/api-client';
import { formatWatTime } from '@skipa/domain/time';
import { PayStatus, State } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { api } from '../api.ts';
import { discardSavedCarts } from '../features/cart/cart-store.ts';
import { PayFrame } from '../features/pay/PayFrame.tsx';
import { clearPendingOrder, pendingOrder } from '../features/pay/pending-order.ts';
import { loadReceipt } from '../features/receipt/receipt-cache.ts';
import { en } from '../i18n/en.ts';
import { naira } from '../lib/format.ts';
import { useOnline } from '../lib/online.ts';
import { shoppingSession } from '../lib/visits.ts';

type Order = Schema<'Order'>;

/** SH-19: after this long pending, "taking longer than usual" (the API also says pendingTooLong). */
export const PENDING_LONG_MS = 120_000;
export const ORDER_POLL_MS = 3_000;

const NOT_PAID: readonly Order['status'][] = ['created', 'pending', 'failed'];
/** Paid, and every state an order reaches only after being paid. */
export const isPaid = (o: Order): boolean =>
  !NOT_PAID.includes(o.status) && typeof o.receiptId === 'string';

function Confirming() {
  const { orderId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const [seenAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const pending = pendingOrder();
  const session =
    pending !== null && pending.orderId === orderId ? shoppingSession(pending.sessionId) : null;

  const order = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => unwrap(api.GET('/v1/orders/{orderId}', { params: { path: { orderId } } })),
    refetchInterval: (q) => {
      const o = q.state.data;
      return o !== undefined && (isPaid(o) || o.status === 'failed') ? false : ORDER_POLL_MS;
    },
    // Keep trying through dropped connections (PY-03).
    retry: true,
    retryDelay: ORDER_POLL_MS,
  });
  const o = order.data;
  const paid = o !== undefined && isPaid(o);

  // Ask the API to check with Paystack now rather than wait for the webhook.
  useEffect(() => {
    void api
      .POST('/v1/orders/{orderId}/verify', { params: { path: { orderId } } })
      .catch(() => undefined);
  }, [orderId]);

  useEffect(() => {
    const sub = subscribeRealtime({
      baseUrl: import.meta.env.VITE_API_URL,
      channels: [`order:${orderId}`],
      onEvent: () => void queryClient.invalidateQueries({ queryKey: ['order', orderId] }),
    });
    return () => {
      sub.close();
    };
  }, [orderId, queryClient]);

  useEffect(() => {
    if (paid) return;
    const t = setInterval(() => {
      setNow(Date.now());
    }, 5_000);
    return () => {
      clearInterval(t);
    };
  }, [paid]);

  // Paid: keep the receipt on the phone, and the cart is done with.
  useEffect(() => {
    if (!paid || typeof o.receiptId !== 'string') return;
    void loadReceipt(o.receiptId).catch(() => undefined);
    void discardSavedCarts(o.branchId).catch(() => undefined);
    clearPendingOrder(orderId);
  }, [paid, o, orderId]);

  const amount = naira(o?.totalKobo ?? pending?.totalKobo ?? 0);
  const branch = session?.branch ?? null;
  const frame = (
    child: React.ReactNode | ((openHelp: (mode?: 'chat' | 'form') => void) => React.ReactNode),
  ) => (
    <PayFrame
      brand={branch?.brand ?? null}
      {...(branch === null ? {} : { branchName: branch.branchName })}
      help={{
        screen: 'confirming',
        store:
          branch === null
            ? null
            : {
                branchId: branch.branchId,
                storeName: branch.storeName,
                branchName: branch.branchName,
              },
        order: {
          id: orderId,
          ...(o === undefined
            ? {}
            : { number: o.orderNumber, status: o.status, totalKobo: o.totalKobo }),
        },
      }}
    >
      {child}
    </PayFrame>
  );

  if (o === undefined && order.isError && pending?.orderId !== orderId)
    return frame(
      <main className="flex flex-1 flex-col justify-center">
        <State
          art="error"
          title={en.payStatus.notFound}
          body=""
          action={{ label: en.common.goHome, onClick: () => void navigate({ to: '/' }) }}
        />
      </main>,
    );

  if (paid)
    return frame(
      <PayStatus
        state="confirmed"
        chip={en.payStatus.paidChip}
        title={en.payStatus.paidTitle}
        amount={amount}
        body={en.payStatus.paidBody(formatWatTime(new Date(o.paidAt ?? now)))}
        primary={{
          label: en.payStatus.showReceipt,
          variant: 'success',
          onClick: () => {
            if (typeof o.receiptId === 'string')
              void navigate({ to: '/receipts/$receiptId', params: { receiptId: o.receiptId } });
          },
        }}
      />,
    );

  if (o?.status === 'failed') {
    const retry = () =>
      session === null
        ? void navigate({ to: '/' })
        : void navigate({ to: '/s/$sessionId/pay', params: { sessionId: session.sessionId } });
    return frame(
      <PayStatus
        state="failed"
        chip={en.payStatus.failedChip}
        title={en.payStatus.failedTitle}
        amount={amount}
        body={en.payStatus.failedBody}
        reference={`${en.payStatus.reference} ${o.orderNumber}`}
        primary={{ label: en.payStatus.tryAgain, onClick: retry }}
        secondary={{ label: en.payStatus.otherWay, onClick: retry }}
      />,
    );
  }

  const since = typeof o?.pendingSince === 'string' ? Date.parse(o.pendingSince) : seenAt;
  const long = o?.pendingTooLong === true || now - since >= PENDING_LONG_MS;
  return frame((openHelp) => (
    <PayStatus
      state={long ? 'pending-long' : 'pending'}
      chip={long ? en.payStatus.longChip : en.payStatus.pendingChip}
      title={long ? en.payStatus.longTitle : en.payStatus.pendingTitle}
      amount={amount}
      body={
        online
          ? long
            ? en.payStatus.longBody
            : en.payStatus.pendingBody
          : en.payStatus.offlineNote
      }
      dontPayAgain={en.payStatus.dontPayAgain}
      {...(o === undefined ? {} : { reference: `${en.payStatus.reference} ${o.orderNumber}` })}
      // 04.3: Need help? while confirming; after 2 minutes, straight to the store's team.
      secondary={
        long && branch !== null
          ? {
              label: en.help.messageStore,
              icon: 'support',
              onClick: () => {
                openHelp('form');
              },
            }
          : {
              label: en.common.needHelp,
              onClick: () => {
                openHelp();
              },
            }
      }
    />
  ));
}

export const Route = createFileRoute('/orders/$orderId/confirming')({ component: Confirming });
