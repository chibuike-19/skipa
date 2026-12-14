// Receipt with the exit QR (SH-F05 05.1, 05.3; SH-20, SH-23, NF-10; BR-02 receipt text): opens from the phone's copy
// with no signal at the exit. The time left is counted on the phone; "used" comes from the API on
// the next check. Expired or used codes are crossed out with what to do instead.
import { formatWatDate, formatWatTime } from '@skipa/domain/time';
import { unwrap } from '@skipa/api-client';
import { Button, Feedback, Icon, ReceiptCard, Sheet, State, type ReceiptState } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { api, subscribeLive } from '../api.ts';
import { waitingRefund } from '../features/outbox/mutations.ts';
import { PayFrame } from '../features/pay/PayFrame.tsx';
import { EmailReceiptSheet } from '../features/receipt/EmailReceiptSheet.tsx';
import { ExitedView } from '../features/receipt/ExitedView.tsx';
import { receiptQuery, type Receipt } from '../features/receipt/receipt-cache.ts';
import { en } from '../i18n/en.ts';
import { naira } from '../lib/format.ts';
import { useSession } from '../session.tsx';

/** Canvas 05.1: "Under 5 minutes left". */
export const EXPIRING_MS = 5 * 60_000;

export function receiptState(r: Receipt, now: number): ReceiptState {
  if (r.exit.status === 'refunded') return 'refunded';
  if (r.exit.status === 'used') return 'used';
  const left = Date.parse(r.exit.validUntil) - now;
  if (r.exit.status === 'expired' || left <= 0) return 'expired';
  return left < EXPIRING_MS ? 'expiring' : 'valid';
}

const watTime = (iso: string): string => formatWatTime(new Date(iso));

const nonEmpty = (text: string | undefined): text is string =>
  text !== undefined && text.trim() !== '';

function Card({ r, now }: { r: Receipt; now: number }) {
  const state = receiptState(r, now);
  const until = watTime(r.exit.validUntil);
  const minutesLeft = Math.ceil((Date.parse(r.exit.validUntil) - now) / 60_000);
  const usedAt = typeof r.exit.usedAt === 'string' ? watTime(r.exit.usedAt) : '';
  const band = {
    valid: [en.receipt.valid, en.receipt.until(until), en.receipt.validHelp],
    expiring: [
      en.receipt.expiring(minutesLeft),
      en.receipt.until(until),
      en.receipt.expiringHelp(until),
    ],
    expired: [en.receipt.expired, en.receipt.expiredAt(until), en.receipt.expiredHelp],
    used: [en.receipt.used, en.receipt.usedAt(usedAt), en.receipt.usedHelp(usedAt)],
    refunded: [en.receipt.refunded, '', en.receipt.refundedHelp],
  }[state];
  const issued = new Date(r.issuedAt);
  const items = r.itemCount ?? r.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <ReceiptCard
      state={state}
      band={band[0] ?? ''}
      {...(band[1] === '' ? {} : { bandRight: band[1] })}
      receiptNumber={r.receiptNumber}
      qrPayload={r.exit.qrPayload ?? null}
      qrLabel={en.receipt.qrLabel(r.receiptNumber)}
      instruction={band[2] ?? ''}
      rows={[
        { label: en.receipt.store, value: <b>{`${r.store.displayName}, ${r.branchName}`}</b> },
        { label: en.receipt.paid, value: `${formatWatDate(issued)}, ${formatWatTime(issued)} WAT` },
        { label: en.receipt.items, value: en.cart.items(items) },
        {
          label: en.receipt.method,
          value:
            typeof r.cardLast4 === 'string'
              ? `${r.paymentMethod} ••••${r.cardLast4}`
              : r.paymentMethod,
        },
      ]}
      totalLabel={en.receipt.total}
      total={naira(r.totalKobo)}
    />
  );
}

function ReceiptScreen() {
  const { receiptId } = Route.useParams();
  const navigate = useNavigate();
  const receipt = useQuery(receiptQuery(receiptId));
  const [now, setNow] = useState(() => Date.now());
  const [itemsOpen, setItemsOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; title: string; body?: string } | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const [exitedId, setExitedId] = useState<string | null>(null);
  const { shopper } = useSession();
  const queryClient = useQueryClient();
  const orderId = receipt.data?.receipt.orderId;
  // The order says which branch, so Need help can reach that store's team (online only).
  const orderInfo = useQuery({
    queryKey: ['order', orderId],
    queryFn: () =>
      unwrap(api.GET('/v1/orders/{orderId}', { params: { path: { orderId: orderId ?? '' } } })),
    enabled: orderId !== undefined,
    staleTime: 60_000,
  });
  const refundWaiting = useQuery({
    queryKey: ['refund-waiting', receiptId],
    queryFn: () => waitingRefund(receiptId),
    networkMode: 'always',
  });

  // The exit check arrives by SSE on the order's channel (polling every 15 s is the fallback).
  useEffect(() => {
    if (orderId === undefined) return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ['receipt', receiptId] });
    const sub = subscribeLive({
      channels: [`order:${orderId}`],
      onOpen: refresh,
      onEvent: refresh,
    });
    return () => {
      sub.close();
    };
  }, [orderId, receiptId, queryClient]);

  useEffect(() => {
    if (toast === null) return;
    const t = setTimeout(() => {
      setToast(null);
    }, 6_000);
    return () => {
      clearTimeout(t);
    };
  }, [toast]);

  // The countdown runs on the phone, offline too.
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, 15_000);
    return () => {
      clearInterval(t);
    };
  }, []);

  const r = receipt.data?.receipt;
  if (r === undefined)
    return (
      <PayFrame brand={null}>
        <main className="flex flex-1 flex-col justify-center">
          {receipt.isError ? (
            <State
              art="error"
              title={en.receipt.notFound}
              body=""
              action={{ label: en.common.goHome, onClick: () => void navigate({ to: '/' }) }}
            />
          ) : null}
        </main>
      </PayFrame>
    );

  const state = receiptState(r, now);
  const savedAt = receipt.data?.savedAt ?? null;
  const items = r.itemCount ?? r.items.reduce((n, i) => n + i.quantity, 0);

  // Through the exit, not rated yet: "You're all done", stars and the rating (05.4). Once shown, it
  // stays until the shopper leaves or opens the receipt: saving the rating turns `ratingPrompt`
  // off, and the next refresh would otherwise take the thanks away.
  const rateNow =
    r.exit.status === 'used' && r.ratingPrompt === true && typeof r.rating !== 'number';
  if (rateNow && exitedId !== r.id) setExitedId(r.id);
  if ((rateNow || exitedId === r.id) && !showReceipt)
    return (
      <PayFrame brand={r.store} branchName={r.branchName}>
        <ExitedView
          receipt={r}
          onViewReceipt={() => {
            setShowReceipt(true);
          }}
        />
      </PayFrame>
    );

  const refund = r.refund ?? null;
  const o = orderInfo.data;
  const help = {
    screen: 'receipt' as const,
    store:
      o === undefined
        ? null
        : { branchId: o.branchId, storeName: r.store.displayName, branchName: r.branchName },
    order: {
      id: r.orderId,
      number: o?.orderNumber ?? r.receiptNumber,
      ...(o === undefined ? {} : { status: o.status }),
      totalKobo: r.totalKobo,
    },
  };
  return (
    <PayFrame brand={r.store} branchName={r.branchName} help={help}>
      {(openHelp) => (
        <>
          {toast !== null && (
            <div className="fixed inset-x-4 top-[76px] z-30 mx-auto max-w-[448px]">
              <Feedback
                kind="toast"
                tone={toast.ok ? 'success' : 'error'}
                title={toast.title}
                {...(toast.body === undefined ? {} : { body: toast.body })}
              />
            </div>
          )}
          <main className="flex flex-1 flex-col gap-3 overflow-y-auto bg-page p-4">
            {savedAt !== null && (
              <p role="status" className="t-caption m-0 text-muted">
                {en.receipt.offline(watTime(savedAt))}
              </p>
            )}
            {/* The store's own receipt text (BR-02), set in the dashboard's Branding. */}
            {nonEmpty(r.store.receiptHeader) && (
              <p className="t-body m-0 text-center font-semibold">{r.store.receiptHeader}</p>
            )}
            <Card r={r} now={now} />
            {nonEmpty(r.store.receiptFooter) && (
              <p className="t-caption m-0 text-center text-secondary">{r.store.receiptFooter}</p>
            )}
            {(state === 'valid' || state === 'expiring') && (
              <p className="t-caption m-0 text-center text-muted">{en.receipt.brightness}</p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                full
                icon="mail"
                label={en.receipt.emailIt}
                onClick={() => {
                  setEmailOpen(true);
                }}
              />
              <Button
                variant="secondary"
                full
                icon="receipt"
                label={en.receipt.allItems(items)}
                onClick={() => {
                  setItemsOpen(true);
                }}
              />
            </div>
            {(state === 'expired' || state === 'used') && help.store !== null && (
              <Button
                size="lg"
                full
                icon="support"
                label={en.help.messageStore}
                onClick={() => {
                  openHelp('form');
                }}
              />
            )}
            {refund !== null ? (
              <Link
                to="/refunds/$refundId"
                params={{ refundId: refund.id }}
                className="t-body-strong flex min-h-[48px] items-center justify-center gap-2 text-link"
              >
                <Icon glyph="refund" size={20} />
                {en.receipt.refundStatus(en.refund.chip[refund.status])}
              </Link>
            ) : refundWaiting.data === true ? (
              <p className="t-caption m-0 text-center text-muted">{en.receipt.refundWaiting}</p>
            ) : (
              state !== 'refunded' && (
                <Link
                  to="/receipts/$receiptId/refund"
                  params={{ receiptId: r.id }}
                  className="t-body-strong flex min-h-[48px] items-center justify-center text-link"
                >
                  {en.receipt.requestRefund}
                </Link>
              )
            )}
            {/* Through the exit: the visit is over, so the way out is home. */}
            {state === 'used' && (
              <Button
                variant="tertiary"
                size="lg"
                full
                icon="home"
                label={en.common.goHome}
                onClick={() => void navigate({ to: '/' })}
              />
            )}
          </main>
          <EmailReceiptSheet
            receiptId={r.id}
            defaultEmail={shopper?.email ?? null}
            open={emailOpen}
            onOpenChange={setEmailOpen}
            onDone={(result) => {
              setEmailOpen(false);
              setToast(
                result.ok
                  ? { ok: true, title: en.receipt.sent, body: en.receipt.sentTo(result.to) }
                  : { ok: false, title: result.message },
              );
            }}
          />
          <Sheet
            open={itemsOpen}
            onOpenChange={setItemsOpen}
            glyph="receipt"
            title={en.receipt.itemsTitle}
            body={`${r.receiptNumber} · ${naira(r.totalKobo)}`}
            primary={{
              label: en.receipt.close,
              onClick: () => {
                setItemsOpen(false);
              },
            }}
          >
            <ul className="m-0 flex max-h-[50vh] list-none flex-col overflow-y-auto p-0">
              {r.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 border-b border-subtle py-2">
                  <span className="t-body">
                    {i.name} × {i.quantity}
                  </span>
                  <span className="t-money-sm">{naira(i.lineTotalKobo)}</span>
                </li>
              ))}
            </ul>
          </Sheet>
        </>
      )}
    </PayFrame>
  );
}

export const Route = createFileRoute('/receipts/$receiptId')({ component: ReceiptScreen });
