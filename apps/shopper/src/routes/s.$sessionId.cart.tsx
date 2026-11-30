// Cart (SH-F03 03.6–03.10, SH-14–16): lines with quantity steppers; removing a line leaves an Undo
// row for 5 s; lines whose price changed show the new total and the old one struck through; lines
// the store paused (price being updated) are paid at a till; empty cart; the limit (PRD 5.3) and
// switched off mid-visit (SD-03) states. Everything here works offline except Pay.
import { Feedback, ProductRow, State } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';

import { track } from '../analytics.ts';
import { CartFooter } from '../features/cart/CartFooter.tsx';
import {
  canAddOneMore,
  isBlocked,
  lineTotal,
  totals,
  unitPrice,
  type CartLine,
} from '../features/cart/cart-model.ts';
import { cart } from '../features/cart/cart-store.ts';
import { useVisit } from '../features/cart/useVisit.ts';
import { useStoreSession } from '../features/entry/useStoreSession.tsx';
import { StarsBadge } from '../features/home/bits.tsx';
import { StoreFrame } from '../features/home/StoreFrame.tsx';
import { en } from '../i18n/en.ts';
import { naira } from '../lib/format.ts';
import type { ShoppingSession } from '../lib/visits.ts';
import { useSession } from '../session.tsx';
import { starsQuery } from './_tabs/profile.tsx';
import { UNDO_MS } from './s.$sessionId.scan.tsx';

interface Removed {
  line: CartLine;
  index: number;
}

const ROW_COPY = {
  each: en.cart.each,
  removed: en.cart.removed,
  undo: en.scan.undo,
  remove: en.cart.remove,
  quantity: en.cart.quantity,
  removeItem: en.cart.removeItem,
  oneFewer: en.cart.oneFewer,
  oneMore: en.cart.oneMore,
};

/** "drinks, snacks, packaged food or household", from the categories the store has on. */
function sectionList(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  return new Intl.ListFormat('en-NG', { type: 'disjunction' }).format(
    names.map((n) => n.toLowerCase()),
  );
}

function CartScreen({ session }: { session: ShoppingSession }) {
  const navigate = useNavigate();
  const visit = useVisit(session);
  const { shopper } = useSession();
  const stars = useQuery({ ...starsQuery, enabled: shopper !== null });
  const [removed, setRemoved] = useState<Removed[]>([]);
  const { sessionId, branch } = session;
  const { lines, quote } = visit.cart;

  useEffect(() => {
    if (removed.length === 0) return;
    const t = setTimeout(() => {
      setRemoved((r) => r.slice(1));
    }, UNDO_MS);
    return () => {
      clearTimeout(t);
    };
  }, [removed]);

  const event = (line: CartLine, quantity: number) => {
    const after = cart.state(sessionId);
    return {
      product_id: line.productId,
      price_kobo: line.unitPriceKobo,
      quantity,
      cart_value_kobo: totals(after.lines, after.quote).totalKobo,
    };
  };

  const remove = (line: CartLine) => {
    const index = lines.findIndex((l) => l.productId === line.productId);
    cart.remove(sessionId, line.productId);
    track('cart_item_removed', event(line, 0));
    setRemoved((r) => [...r, { line, index }]);
  };

  const undo = (r: Removed) => {
    cart.restore(sessionId, r.line, r.index);
    track('cart_item_added', event(r.line, r.line.quantity));
    setRemoved((all) => all.filter((x) => x !== r));
  };

  const toScan = () => void navigate({ to: '/s/$sessionId/scan', params: { sessionId } });

  // Removed rows stay where the line was, with Undo.
  const rows: ReactNode[] = lines.map((line) => {
    const blocked = isBlocked(line, quote);
    const change = quote?.priceChanges.find((c) => c.productId === line.productId);
    const unit = unitPrice(line, quote);
    const diff = change === undefined ? 0 : change.newPriceKobo - change.oldPriceKobo;
    return (
      <ProductRow
        key={line.productId}
        state={blocked ? 'paused' : change !== undefined ? 'price-changed' : 'default'}
        name={line.name}
        unit={naira(unit)}
        total={naira(lineTotal(line, quote))}
        {...(change === undefined ? {} : { oldTotal: naira(lineTotal(line, null)) })}
        {...(blocked
          ? { note: en.cart.paused }
          : change === undefined
            ? {}
            : {
                note: diff >= 0 ? en.cart.priceUp(naira(diff)) : en.cart.priceDown(naira(-diff)),
              })}
        quantity={line.quantity}
        atMax={!canAddOneMore(lines, line, quote, session.limits)}
        onQuantity={(q) => {
          if (q <= 0) {
            remove(line);
            return;
          }
          cart.setQuantity(sessionId, line.productId, q);
          track('cart_quantity_changed', event(line, q));
        }}
        onRemove={() => {
          remove(line);
        }}
        copy={ROW_COPY}
      />
    );
  });
  for (const r of [...removed].sort((a, b) => a.index - b.index))
    void rows.splice(
      Math.min(r.index, rows.length),
      0,
      <ProductRow
        key={`removed-${r.line.productId}`}
        state="removed"
        name={r.line.name}
        unit=""
        total=""
        quantity={0}
        onQuantity={() => undefined}
        onUndo={() => {
          undo(r);
        }}
        copy={ROW_COPY}
      />,
    );

  const sections = sectionList(
    [...(visit.catalogue?.categories.values() ?? [])].filter((c) => c.active).map((c) => c.name),
  );
  const here = stars.data?.byStore.find((s) => s.organisationId === branch.organisationId);

  return (
    <StoreFrame brand={branch.brand} branchName={branch.branchName} footer={false} onBack={toScan}>
      {visit.cart.problem === 'switched_off' && (
        <Feedback kind="banner" tone="warning" title={en.cart.offTitle} body={en.cart.offBody} />
      )}
      {visit.cart.problem === 'timed_out' ? (
        <main className="flex flex-1 flex-col justify-center">
          <State
            art="error"
            title={en.cart.timedOutTitle}
            body={en.cart.timedOutBody}
            action={{ label: en.common.goHome, onClick: () => void navigate({ to: '/' }) }}
          />
        </main>
      ) : lines.length === 0 && removed.length === 0 && visit.cart.loaded ? (
        <main className="flex flex-1 flex-col justify-center">
          <State
            art="basket"
            title={en.cart.emptyTitle}
            body={sections === null ? en.cart.emptyBodyGeneric : en.cart.emptyBody(sections)}
            action={{ label: en.cart.startScanning, icon: 'scan', onClick: toScan }}
          />
        </main>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between px-4 pt-4 pb-2">
            <h1 className="t-h1 m-0">{en.cart.title}</h1>
            {here !== undefined && <StarsBadge count={here.stars} />}
          </div>
          <div className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 pb-3">{rows}</div>
        </main>
      )}
      {visit.cart.problem !== 'timed_out' && (
        <CartFooter
          visit={visit}
          secondary={{ glyph: 'scan', label: en.cart.scanAnother, onClick: toScan }}
        />
      )}
    </StoreFrame>
  );
}

function Cart() {
  const session = useStoreSession();
  if (session === null) return <Navigate to="/" replace />;
  return <CartScreen session={session} />;
}

export const Route = createFileRoute('/s/$sessionId/cart')({ component: Cart });
