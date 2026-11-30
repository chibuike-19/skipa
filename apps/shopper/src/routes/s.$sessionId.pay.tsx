// Choose how to pay (SH-F04 04.1) arrives with Paystack in F3. Until then Pay ends here, after the
// price check, with the total the shopper agreed to.
import { State } from '@skipa/ui';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';

import { totals } from '../features/cart/cart-model.ts';
import { useCart } from '../features/cart/cart-store.ts';
import { useStoreSession } from '../features/entry/useStoreSession.tsx';
import { StoreFrame } from '../features/home/StoreFrame.tsx';
import { en } from '../i18n/en.ts';
import { naira } from '../lib/format.ts';
import type { ShoppingSession } from '../lib/visits.ts';

function PayScreen({ session }: { session: ShoppingSession }) {
  const navigate = useNavigate();
  const { lines, quote } = useCart(session.sessionId);
  const { totalKobo } = totals(lines, quote);
  const back = () =>
    void navigate({ to: '/s/$sessionId/cart', params: { sessionId: session.sessionId } });
  return (
    <StoreFrame brand={session.branch.brand} branchName={session.branch.branchName} onBack={back}>
      <main className="flex flex-1 flex-col justify-center">
        <State
          art="basket"
          title={en.pay.title(naira(totalKobo))}
          body={en.pay.comingBody}
          action={{ label: en.pay.backToCart, variant: 'secondary', onClick: back }}
        />
      </main>
    </StoreFrame>
  );
}

function Pay() {
  const session = useStoreSession();
  if (session === null) return <Navigate to="/" replace />;
  return <PayScreen session={session} />;
}

export const Route = createFileRoute('/s/$sessionId/pay')({ component: Pay });
