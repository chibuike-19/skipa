// Guest or register (SH-F02 02.1, SH-05, SH-06): first visit, after the intro. Guests shop with no
// details; registering keeps receipts from every store and earns stars. "I've used Skipa before"
// signs a registered shopper in on a new phone (SH-08, Q06).
import { Button } from '@skipa/ui';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';

import { track } from '../analytics.ts';
import { useStoreSession } from '../features/entry/useStoreSession.tsx';
import { StoreFrame } from '../features/home/StoreFrame.tsx';
import { en } from '../i18n/en.ts';

function Choice() {
  const navigate = useNavigate();
  const session = useStoreSession();
  if (session === null) return <Navigate to="/" replace />;
  const { sessionId, branch } = session;
  return (
    <StoreFrame brand={branch.brand} branchName={branch.branchName} footer={false}>
      <main className="flex flex-1 flex-col gap-4 px-4 pt-6 pb-4">
        <h1 className="t-h1 m-0">{en.register.choiceTitle}</h1>
        <section
          aria-labelledby="opt-register"
          className="flex flex-col gap-3 rounded-lg border-2 border-brand-primary bg-surface p-4"
        >
          <span className="flex items-center justify-between">
            <h2 id="opt-register" className="t-h3 m-0">
              {en.register.registerTitle}
            </h2>
            <span className="t-caption rounded-pill bg-brand-accent-subtle px-[10px] py-[2px] font-semibold">
              {en.register.oneStar}
            </span>
          </span>
          <ul className="t-body m-0 flex flex-col gap-1 pl-5 text-secondary">
            {en.register.registerPoints.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <Button
            size="lg"
            full
            label={en.register.registerTitle}
            onClick={() => void navigate({ to: '/register', search: { session: sessionId } })}
          />
        </section>
        <section
          aria-labelledby="opt-guest"
          className="flex flex-col gap-3 rounded-lg border border-default bg-surface p-4"
        >
          <h2 id="opt-guest" className="t-h3 m-0">
            {en.register.guestTitle}
          </h2>
          <p className="t-body m-0 text-secondary">{en.register.guestBody}</p>
          <Button
            variant="secondary"
            size="lg"
            full
            label={en.register.continueGuest}
            onClick={() => {
              track('continued_as_guest', {}, { screen: 'guest_or_register' });
              void navigate({ to: '/s/$sessionId/scan', params: { sessionId } });
            }}
          />
        </section>
        <div className="mt-auto flex justify-center">
          <Button
            variant="link"
            size="md"
            label={en.register.usedBefore}
            onClick={() => void navigate({ to: '/sign-in', search: { session: sessionId } })}
          />
        </div>
      </main>
    </StoreFrame>
  );
}

export const Route = createFileRoute('/s/$sessionId/welcome')({ component: Choice });
