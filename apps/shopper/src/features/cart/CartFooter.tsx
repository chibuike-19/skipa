// The cart bar at the foot of the scan and cart screens (SH-F03 CartBar) and the Pay step that
// starts there (SH-16): Pay sends the cart for a price check first, locked while it runs, so a
// double tap sends once. Changed prices open the "A price changed" sheet before paying (03.9).
import { CartBar, Sheet, Wordmark, type CartBarState, type Glyph } from '@skipa/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { track } from '../../analytics.ts';
import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import { lineTotal, totals, unitPrice, type CartQuote } from './cart-model.ts';
import { cart, syncCart } from './cart-store.ts';
import type { Visit } from './useVisit.ts';

export function CartFooter({
  visit,
  secondary,
  onSummary,
}: {
  visit: Visit;
  secondary: { glyph: Glyph; label: string; onClick: () => void };
  onSummary?: () => void;
}) {
  const navigate = useNavigate();
  const { session, itemCount, totalKobo, limit, online } = visit;
  const sessionId = session.sessionId;
  const [checking, setChecking] = useState(false);
  const [changed, setChanged] = useState<CartQuote | null>(null);
  const [failed, setFailed] = useState(false);

  const goPay = () => void navigate({ to: '/s/$sessionId/pay', params: { sessionId } });

  async function pay(): Promise<void> {
    // Pay tapped (AD §9.1), with the cart as the shopper saw it.
    track('checkout_started', { cart_value_kobo: totalKobo, item_count: itemCount });
    setChecking(true);
    setFailed(false);
    try {
      const state = await syncCart(sessionId);
      if (state.problem !== null || state.quote === null) return;
      if (state.quote.priceChanges.length > 0) {
        setChanged(state.quote);
        return;
      }
      const now = totals(state.lines, state.quote);
      if (now.itemCount === 0) return;
      goPay();
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }

  const off = visit.cart.problem === 'switched_off';
  const state: CartBarState = off
    ? 'off'
    : itemCount === 0
      ? 'empty'
      : limit !== null
        ? 'limit'
        : !online
          ? 'offline'
          : checking
            ? 'checking'
            : 'default';
  const notice =
    state === 'limit'
      ? limit === 'items'
        ? en.cart.limitItems(session.limits.maxItems)
        : en.cart.limit(naira(session.limits.maxValueKobo))
      : state === 'offline'
        ? en.cart.offline
        : undefined;

  const changedLines =
    changed === null
      ? []
      : visit.cart.lines.filter((l) =>
          changed.priceChanges.some((c) => c.productId === l.productId),
        );
  const newTotal = changed === null ? 0 : totals(visit.cart.lines, changed).totalKobo;

  return (
    <>
      {failed && (
        <p role="alert" className="t-caption m-0 bg-surface px-4 pt-2 text-status-error-text">
          {en.errors.offline}
        </p>
      )}
      <CartBar
        state={state}
        countLabel={en.cart.items(itemCount)}
        total={naira(totalKobo)}
        payLabel={
          state === 'off'
            ? en.cart.payOff
            : state === 'empty'
              ? en.cart.payEmpty
              : en.cart.pay(naira(totalKobo))
        }
        checkingLabel={en.cart.checking}
        onPay={() => void pay()}
        secondary={secondary}
        {...(onSummary === undefined ? {} : { onSummary, summaryLabel: en.cart.open })}
        {...(notice === undefined ? {} : { notice })}
        footer={
          <>
            {en.storePage.poweredBy} <Wordmark height={14} />
          </>
        }
      />
      <Sheet
        open={changed !== null}
        onOpenChange={(open) => {
          if (!open) setChanged(null);
        }}
        glyph="tag"
        tone="warning"
        title={changedLines.length > 1 ? en.cart.pricesChangedTitle : en.cart.priceChangedTitle}
        body={en.cart.priceChangedBody}
        primary={{
          label: en.cart.pay(naira(newTotal)),
          onClick: () => {
            cart.acceptPrices(sessionId);
            setChanged(null);
            goPay();
          },
        }}
        secondary={
          changedLines.length === 1 && changedLines[0] !== undefined
            ? {
                label: en.cart.removeThis,
                onClick: () => {
                  const only = changedLines[0];
                  if (only !== undefined) cart.remove(sessionId, only.productId);
                  setChanged(null);
                },
              }
            : {
                label: en.cart.checkCart,
                onClick: () => {
                  cart.acceptPrices(sessionId);
                  setChanged(null);
                  void navigate({ to: '/s/$sessionId/cart', params: { sessionId } });
                },
              }
        }
      >
        {changed !== null && (
          <div className="flex flex-col rounded-md border border-subtle">
            {changedLines.map((l) => (
              <div key={l.productId} className="flex justify-between gap-3 px-4 py-3">
                <span className="t-body-strong">
                  {l.name} × {l.quantity}
                </span>
                <span className="flex items-baseline gap-2">
                  <s className="t-caption text-muted">{naira(lineTotal(l, null))}</s>
                  <span className="t-money">
                    {naira(lineTotal({ ...l, unitPriceKobo: unitPrice(l, changed) }, null))}
                  </span>
                </span>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-subtle px-4 py-3">
              <span className="t-body-strong">{en.cart.newTotal}</span>
              <span className="t-money">{naira(newTotal)}</span>
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}
