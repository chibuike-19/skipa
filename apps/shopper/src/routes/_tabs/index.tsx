// Skipa home · Home tab (SH-F10 10.1, D-10, D-15): scan a store's QR, the last store one tap
// away, and recent receipts for registered shoppers; guests get Find a store and Register.
import { unwrap } from '@skipa/api-client';
import { Button, Icon, SkeletonRows, SkipaHeader } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { useTabViewed } from '../../analytics.ts';
import { api } from '../../api.ts';
import { savedCartSummary } from '../../features/cart/saved-cart.ts';
import { HelpHost } from '../../features/help/HelpHost.tsx';
import { CARD, StarsBadge, StoreMark } from '../../features/home/bits.tsx';
import { HomeTour } from '../../features/tours/HomeTour.tsx';
import { en } from '../../i18n/en.ts';
import {
  firstName,
  naira,
  partOfDay,
  timeAgo,
  whenInSentence,
  whenShort,
} from '../../lib/format.ts';
import { useVisits } from '../../lib/visits.ts';
import { useSession } from '../../session.tsx';

export const recentReceiptsQuery = {
  queryKey: ['account', 'receipts', { limit: 2 }] as const,
  queryFn: () => unwrap(api.GET('/v1/me/receipts', { params: { query: { limit: 2 } } })),
};

function QrCard() {
  const navigate = useNavigate();
  return (
    <section
      aria-labelledby="qr-card"
      data-tour="home-qr"
      className="flex flex-col gap-3 rounded-lg bg-skipa-primary p-4 text-skipa-on-primary"
    >
      <span className="flex items-center gap-3">
        <Icon glyph="qr" size={32} />
        <h2 id="qr-card" className="t-h3 m-0">
          {en.home.qrTitle}
        </h2>
      </span>
      <p className="t-body m-0 opacity-90">{en.home.qrBody}</p>
      <Button
        variant="inverse"
        size="lg"
        full
        icon="scan"
        label={en.home.qrButton}
        onClick={() => void navigate({ to: '/scan-store' })}
      />
    </section>
  );
}

function LastStore() {
  const { last } = useVisits();
  // A cart saved in the last 24 h at that store (SH-03): the card resumes it (canvas 10.1).
  const [saved] = useState(() => savedCartSummary());
  if (last === null) return null;
  const resume =
    saved !== null && saved.branchId === last.branchId && saved.qrCode !== null
      ? { ...saved, qrCode: saved.qrCode }
      : null;
  const inner = (
    <>
      <StoreMark name={last.storeName} logoUrl={last.logoUrl} />
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="t-body-strong">{en.home.lastStore(`${last.storeName} ${last.branchName}`)}</b>
        <span className="t-caption text-muted">
          {resume === null
            ? en.home.lastVisit(whenInSentence(last.at))
            : en.home.savedCart(resume.itemCount, timeAgo(resume.updatedAt))}
        </span>
      </span>
      <Icon glyph="chevron-right" size={20} />
    </>
  );
  const className = `${CARD} flex items-center gap-3 px-[14px] py-3 text-primary no-underline`;
  return resume === null ? (
    <Link to="/stores/$branchId" params={{ branchId: last.branchId }} className={className}>
      {inner}
    </Link>
  ) : (
    <Link
      to="/q/$qrCode"
      params={{ qrCode: resume.qrCode }}
      search={{ from: 'resume' }}
      className={className}
    >
      {inner}
    </Link>
  );
}

function RecentReceipts() {
  const receipts = useQuery(recentReceiptsQuery);
  if (receipts.isPending) return <SkeletonRows rows={2} label={en.home.loading} />;
  const rows = receipts.data?.data ?? [];
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="recent" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h2 id="recent" className="t-label m-0">
          {en.home.recent}
        </h2>
        <Link to="/profile/receipts" className="t-caption font-semibold text-skipa-primary">
          {en.home.seeAll}
        </Link>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((r) => (
          <li key={r.id}>
            <Link
              to="/receipts/$receiptId"
              params={{ receiptId: r.id }}
              className="flex min-h-[56px] items-center gap-3 rounded-md bg-surface px-[14px] py-2 text-primary no-underline"
            >
              <span className="flex flex-1 flex-col">
                <span className="t-body-strong">{`${r.storeName} · ${r.branchName}`}</span>
                <span className="t-caption text-muted">{whenShort(r.issuedAt)}</span>
              </span>
              <span className="t-money-sm">{naira(r.totalKobo)}</span>
              <Icon glyph="chevron-right" size={18} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GuestCards() {
  const navigate = useNavigate();
  return (
    <>
      <Button
        variant="secondary"
        size="lg"
        full
        icon="search"
        label={en.home.findStore}
        onClick={() => void navigate({ to: '/stores' })}
      />
      <section
        aria-labelledby="keep"
        className={`${CARD} flex flex-col items-start gap-[10px] p-4`}
      >
        <h2 id="keep" className="t-h3 m-0">
          {en.home.keepTitle}
        </h2>
        <p className="t-body m-0 text-secondary">{en.home.keepBody}</p>
        <Button
          size="md"
          label={en.home.register}
          onClick={() => void navigate({ to: '/register' })}
        />
      </section>
    </>
  );
}

function Home() {
  useTabViewed('home');
  const navigate = useNavigate();
  const { shopper, status } = useSession();
  const { tour } = Route.useSearch();
  return (
    <HelpHost target={{ screen: 'home', store: null, order: null }}>
      {(openHelp) => (
        <>
          <SkipaHeader
            copy={{ profile: en.header.profile, help: en.header.help }}
            onHelp={() => {
              openHelp();
            }}
            avatar={
              shopper === null
                ? undefined
                : { id: shopper.avatar, onClick: () => void navigate({ to: '/profile' }) }
            }
          />
          <main className="flex flex-col gap-4 p-4">
            <div className="flex flex-col items-start gap-2">
              <h1 className="t-h1 m-0">
                {shopper === null
                  ? en.home.helloGuest
                  : en.home.hello(partOfDay(new Date()), firstName(shopper.name))}
              </h1>
              {shopper !== null && <StarsBadge count={shopper.starsTotal} />}
            </div>
            <QrCard />
            <LastStore />
            {shopper === null ? <GuestCards /> : <RecentReceipts />}
          </main>
          {status === 'ready' && (
            <HomeTour
              replay={tour === 'replay'}
              onReplayStarted={() => void navigate({ to: '/', search: {}, replace: true })}
            />
          )}
        </>
      )}
    </HelpHost>
  );
}

export const Route = createFileRoute('/_tabs/')({
  // Profile → Help and app tour opens Skipa home with ?tour=replay (D-22).
  validateSearch: (search: Record<string, unknown>): { tour?: 'replay' } =>
    search.tour === 'replay' ? { tour: 'replay' } : {},
  component: Home,
});
