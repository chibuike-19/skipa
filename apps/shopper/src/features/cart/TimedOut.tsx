// Session timed out (SH-F01 01.7, SH-03): the visit was paused after the timeout, but the cart is
// still on the phone. Continue checks in again at the same entrance and carries the items over
// (prices are checked again before paying); Start a new cart forgets them first.
import { unwrap } from '@skipa/api-client';
import { Button, Icon } from '@skipa/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { api } from '../../api.ts';
import { en } from '../../i18n/en.ts';
import type { ShoppingSession } from '../../lib/visits.ts';
import { sessionQrCode } from '../../lib/visits.ts';
import { StoreFrame } from '../home/StoreFrame.tsx';
import { DEFAULT_TIMEOUT_MINUTES, discardSavedCarts } from './cart-store.ts';

export function TimedOut({ session, itemCount }: { session: ShoppingSession; itemCount: number }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const { branch, sessionId } = session;
  const qrCode = sessionQrCode(sessionId);
  const minutes = session.sessionTimeoutMinutes ?? DEFAULT_TIMEOUT_MINUTES;

  const checkInAgain = () =>
    qrCode === null
      ? navigate({ to: '/scan-store' })
      : navigate({ to: '/q/$qrCode', params: { qrCode }, search: { from: 'resume' } });

  const startNew = async () => {
    setBusy(true);
    await discardSavedCarts(branch.branchId).catch(() => undefined);
    // Tell the API this visit is over; it ends it on its own otherwise.
    void unwrap(
      api.POST('/v1/sessions/{sessionId}/end', { params: { path: { sessionId } } }),
    ).catch(() => undefined);
    await checkInAgain();
  };

  return (
    <StoreFrame brand={branch.brand} branchName={branch.branchName} footer={false}>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <span className="flex size-[88px] items-center justify-center rounded-full bg-sunken">
          <Icon glyph="clock" size={44} />
        </span>
        <h1 className="t-h1 m-0">{en.timedOut.title}</h1>
        <p className="t-body-lg m-0 text-secondary">
          {en.timedOut.away(minutes)} {itemCount > 0 && en.timedOut.saved(itemCount)}
        </p>
      </main>
      <div className="flex flex-col gap-2 p-4">
        {itemCount > 0 ? (
          <>
            <Button
              size="lg"
              full
              label={en.timedOut.continue(itemCount)}
              disabled={busy}
              onClick={() => void checkInAgain()}
            />
            <Button
              variant="tertiary"
              size="lg"
              full
              label={en.timedOut.startNew}
              loading={busy}
              onClick={() => void startNew()}
            />
            <span className="t-caption text-center text-muted">{en.timedOut.recheck}</span>
          </>
        ) : (
          <Button
            size="lg"
            full
            label={en.timedOut.startAgain}
            loading={busy}
            onClick={() => void startNew()}
          />
        )}
      </div>
    </StoreFrame>
  );
}
