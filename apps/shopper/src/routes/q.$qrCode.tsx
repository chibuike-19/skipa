// Check-in (SH-F01 01.1–01.5, 01.8; SH-01, SH-02, SH-04, NF-05): the entrance QR opens a shopping
// session at that branch, in the store's brand. Switched off → tills; payments unavailable → tills
// (NF-05); first visit → intro; returning → welcome (with the store switcher, D-14).
import { ApiError, unwrap } from '@skipa/api-client';
import { BARCODE_FORMATS } from '@skipa/scan/barcode';
import { Button, Feedback, Icon, Spinner, State, Wordmark } from '@skipa/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { setTrackContext, track } from '../analytics.ts';
import { api, ensureDevice, storedDevice } from '../api.ts';
import { ErrorScreen } from '../errors.tsx';
import { carryOverSavedCart } from '../features/cart/cart-store.ts';
import { catalogueQuery } from '../features/cart/useVisit.ts';
import { StoreSwitcher, useCanSwitchStore } from '../features/entry/StoreSwitcher.tsx';
import { StoreCover, StoreFrame } from '../features/home/StoreFrame.tsx';
import { StarsBadge } from '../features/home/bits.tsx';
import { en } from '../i18n/en.ts';
import { dayAndPart, firstName, shortDate } from '../lib/format.ts';
import { PRIVACY_NOTICE_URL } from '../lib/privacy.ts';
import { isStoreCode } from '../lib/qr.ts';
import {
  isFirstVisit,
  recordVisit,
  saveShoppingSession,
  type ShoppingSession,
} from '../lib/visits.ts';
import { DEVICE_KEY, useSession, useSignOut } from '../session.tsx';
import { starsQuery } from './_tabs/profile.tsx';
import { visitedStoresQuery } from './profile.receipts.tsx';

type From = 'home' | 'resume';
const ENTRY = { home: 'skipa_home_scan', resume: 'resume' } as const;

/** Shown on slow data after 4 s (Eng notes, 01.1 loading-slow). */
const SLOW_MS = 4_000;

function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setSlow(true);
    }, SLOW_MS);
    return () => {
      clearTimeout(t);
    };
  }, []);
  return (
    <main className="relative flex flex-1 flex-col items-center justify-center gap-8 p-6">
      <Spinner label={en.checkIn.loadingGeneric} size={40} />
      {slow && (
        <Feedback
          kind="alert"
          tone="info"
          title={en.checkIn.slowTitle}
          body={en.checkIn.slowBody}
        />
      )}
      <span className="t-caption absolute bottom-5 flex items-center gap-[6px]">
        {en.storePage.poweredBy} <Wordmark height={14} />
      </span>
    </main>
  );
}

function SwitchedOff({ session }: { session: ShoppingSession }) {
  const { branch } = session;
  return (
    <StoreFrame brand={branch.brand} branchName={branch.branchName}>
      <main className="flex flex-1 flex-col justify-center">
        <State art="off" title={en.checkIn.offTitle} body={en.checkIn.offBody} />
      </main>
      {branch.serviceDesk !== undefined && (
        <div className="p-4">
          <Feedback
            kind="alert"
            tone="neutral"
            title={en.checkIn.tillsTitle}
            body={en.checkIn.tillsBody(branch.serviceDesk)}
          />
        </div>
      )}
    </StoreFrame>
  );
}

function PaymentsUnavailable({
  session,
  onCheckAgain,
  checking,
}: {
  session: ShoppingSession;
  onCheckAgain: () => void;
  checking: boolean;
}) {
  return (
    <StoreFrame brand={session.branch.brand} branchName={session.branch.branchName}>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <span className="flex size-[88px] items-center justify-center rounded-full bg-status-warning text-status-on-warning">
          <Icon glyph="alert" size={48} />
        </span>
        <h1 className="t-h1 m-0">{en.checkIn.unavailableTitle}</h1>
        <p className="t-body-lg m-0 text-secondary">{en.checkIn.unavailableBody}</p>
      </main>
      <div className="p-4">
        <Button
          variant="secondary"
          size="lg"
          full
          icon="refresh"
          label={en.checkIn.checkAgain}
          loading={checking}
          onClick={onCheckAgain}
        />
      </div>
    </StoreFrame>
  );
}

function Intro({ session, onStart }: { session: ShoppingSession; onStart: () => void }) {
  const { branch } = session;
  return (
    <StoreFrame brand={branch.brand} branchName={branch.branchName} footer={false}>
      <StoreCover url={branch.brand.coverUrl} height={120} />
      <main className="flex flex-1 flex-col gap-4 p-4">
        <h1 className="t-h1 m-0">
          {branch.brand.welcomeMessage ??
            en.checkIn.welcomeTo(`${branch.storeName} ${branch.branchName}`)}
        </h1>
        <ol className="m-0 flex list-none flex-col gap-[10px] p-0">
          {en.checkIn.steps.map((st) => (
            <li key={st.title} className="flex items-center gap-3">
              <span className="flex size-[40px] flex-none items-center justify-center rounded-full bg-brand-primary-subtle text-brand-primary-text">
                <Icon glyph={st.glyph} size={20} />
              </span>
              <span className="t-body">
                <b>{st.title}</b> {st.body}
              </span>
            </li>
          ))}
        </ol>
        <p className="t-caption m-0 text-muted">{en.checkIn.elsewhere}</p>
      </main>
      <div className="flex flex-col gap-1 px-4 pb-2">
        <Button
          size="lg"
          full
          label={en.checkIn.startShopping}
          iconRight="arrow-right"
          onClick={onStart}
        />
        <span className="t-caption py-[6px] text-center text-muted">
          {en.checkIn.privacyPrefix}{' '}
          {/* Underlined: inside a sentence, colour alone isn’t enough (WCAG 1.4.1). */}
          <a href={PRIVACY_NOTICE_URL} target="_blank" rel="noreferrer" className="underline">
            {en.checkIn.privacyLink}
          </a>
          .
        </span>
      </div>
    </StoreFrame>
  );
}

function Welcome({ session }: { session: ShoppingSession }) {
  const navigate = useNavigate();
  const { shopper } = useSession();
  const signOut = useSignOut();
  const [switching, setSwitching] = useState(false);
  const registered = shopper !== null;
  const canSwitch = useCanSwitchStore(registered);
  const stars = useQuery({ ...starsQuery, enabled: registered });
  const visited = useQuery({ ...visitedStoresQuery, enabled: registered });
  const { branch } = session;
  const here = stars.data?.byStore.find((s) => s.organisationId === branch.organisationId);
  const lastHere = visited.data?.find((s) => s.organisationId === branch.organisationId);
  return (
    <StoreFrame
      brand={branch.brand}
      branchName={branch.branchName}
      footer={false}
      {...(canSwitch
        ? {
            onSwitchStore: () => {
              setSwitching(true);
            },
          }
        : {})}
    >
      <main className="flex flex-1 flex-col justify-center gap-4 p-6">
        <span className="t-label text-muted">{dayAndPart(new Date())}</span>
        <h1 className="t-display m-0">
          {registered ? en.checkIn.welcomeBack(firstName(shopper.name)) : en.checkIn.goodToSeeYou}
        </h1>
        {registered ? (
          <>
            {here !== undefined && <StarsBadge count={here.stars} className="self-start" />}
            <p className="t-body m-0 text-secondary">
              {lastHere === undefined
                ? ''
                : `${en.checkIn.lastVisit(shortDate(lastHere.lastVisitAt))} `}
              {en.checkIn.registeredNote}
            </p>
          </>
        ) : (
          <p className="t-body m-0 text-secondary">{en.checkIn.guestNote}</p>
        )}
      </main>
      <div className="flex flex-col gap-2 p-4">
        <Button
          size="lg"
          full
          icon="scan"
          label={en.checkIn.startScanning}
          onClick={() =>
            void navigate({ to: '/s/$sessionId/scan', params: { sessionId: session.sessionId } })
          }
        />
        {registered ? (
          <Button
            variant="tertiary"
            size="lg"
            full
            label={en.checkIn.notYou(firstName(shopper.name))}
            loading={signOut.isPending}
            onClick={() => {
              signOut.mutate();
            }}
          />
        ) : (
          <Button
            variant="tertiary"
            size="lg"
            full
            label={en.checkIn.registerQuick}
            onClick={() =>
              void navigate({ to: '/register', search: { session: session.sessionId } })
            }
          />
        )}
      </div>
      {registered && (
        <StoreSwitcher
          open={switching}
          onOpenChange={setSwitching}
          hereOrg={branch.organisationId}
          hereName={`${branch.storeName} ${branch.branchName}`}
        />
      )}
    </StoreFrame>
  );
}

/** A visit begins: keep the session on the phone, remember the store, tag analytics. */
function startVisit(session: ShoppingSession, qrCode: string): void {
  saveShoppingSession(session, qrCode);
  setTrackContext({ sessionId: session.sessionId, branchId: session.branch.branchId });
  recordVisit({
    branchId: session.branch.branchId,
    organisationId: session.branch.organisationId,
    storeName: session.branch.storeName,
    branchName: session.branch.branchName,
    logoUrl: session.branch.brand.logoSquareUrl ?? null,
    at: new Date().toISOString(),
  });
}

function NotAStoreCode() {
  const navigate = useNavigate();
  return (
    <main className="flex flex-1 flex-col justify-center">
      <State
        art="error"
        title={en.checkIn.badCode}
        body={en.checkIn.badCodeBody}
        action={{
          label: en.scanStore.title,
          icon: 'scan',
          onClick: () => void navigate({ to: '/scan-store' }),
        }}
      />
    </main>
  );
}

function CheckIn() {
  const { qrCode } = Route.useParams();
  const { from } = Route.useSearch();
  const navigate = useNavigate();
  const { shopper, status, device, offline } = useSession();
  const queryClient = useQueryClient();
  const valid = isStoreCode(qrCode);
  const entryPoint = from === undefined ? 'store_qr' : ENTRY[from];

  // One check-in per QR opening: a query (not a mutation) so StrictMode and re-renders reuse it.
  // "First visit?" is read before this visit is recorded, and stays with the result.
  const checkIn = useQuery({
    queryKey: ['check-in', qrCode, entryPoint],
    queryFn: async () => {
      // The phone couldn't be registered when Skipa opened: register it now, and if that fails
      // show why (SYS-429 "wait a moment", offline). Going on without one gets AUTH-001, "Please
      // sign in again", which means nothing to a guest.
      if (storedDevice() === null) queryClient.setQueryData(DEVICE_KEY, await ensureDevice());
      const session = await unwrap(api.POST('/v1/check-ins', { body: { qrCode, entryPoint } }));
      const first = isFirstVisit(session.branch.branchId);
      let carried = 0;
      if (session.status === 'active') {
        startVisit(session, qrCode);
        // A cart saved at this branch in the last 24 h joins the new visit (SH-03, IR-13).
        carried = await carryOverSavedCart(
          session.sessionId,
          session.branch.branchId,
          qrCode,
        ).catch(() => 0);
        // The product list downloads while the shopper reads the welcome (SH-11, 01.1).
        void queryClient.query(catalogueQuery(session.branch.branchId)).catch(() => undefined);
        // So is the barcode reader, on phones without a built-in one (iPhone).
        void import('@skipa/scan/detector').then((m) => {
          m.warmUpDetector(BARCODE_FORMATS);
        });
      }
      return { session, first, carried };
    },
    // The check-in needs only the device (a signed-in shopper is known by the cookie), so it goes
    // out alongside GET /v1/me rather than after it: one round trip less on a first open (H1, 3G).
    enabled: valid && (device !== null || offline),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const session = checkIn.data?.session;

  useEffect(() => {
    track(
      'qr_code_scanned',
      { qr_location: 'entrance', entry_point: entryPoint },
      { screen: 'check_in' },
    );
  }, [entryPoint]);

  if (!valid || (checkIn.error instanceof ApiError && checkIn.error.code === 'SYS-400'))
    return <NotAStoreCode />;
  if (checkIn.isError)
    return (
      <main className="flex flex-1 flex-col justify-center">
        <ErrorScreen
          error={checkIn.error}
          onRetry={() => void checkIn.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      </main>
    );
  // The screen still waits for the profile, so a returning shopper is never shown the guest one.
  if (session === undefined || status !== 'ready') return <Loading />;
  if (session.status === 'switched_off') return <SwitchedOff session={session} />;
  if (session.status === 'payments_unavailable')
    return (
      <PaymentsUnavailable
        session={session}
        checking={checkIn.isFetching}
        onCheckAgain={() => void checkIn.refetch()}
      />
    );
  // Back from a paused visit or Skipa home's "Continue": straight to the cart, prices re-checked.
  if (from === 'resume' && (checkIn.data?.carried ?? 0) > 0)
    return <Navigate to="/s/$sessionId/cart" params={{ sessionId: session.sessionId }} replace />;
  if (checkIn.data?.first === true)
    return (
      <Intro
        session={session}
        onStart={() => {
          // Guests choose guest or register (02.1); registered shoppers go straight to scanning.
          void navigate(
            shopper === null
              ? { to: '/s/$sessionId/welcome', params: { sessionId: session.sessionId } }
              : { to: '/s/$sessionId/scan', params: { sessionId: session.sessionId } },
          );
        }}
      />
    );
  return <Welcome session={session} />;
}

export const Route = createFileRoute('/q/$qrCode')({
  validateSearch: (search: Record<string, unknown>): { from?: From } =>
    search.from === 'home' || search.from === 'resume' ? { from: search.from } : {},
  component: CheckIn,
});
