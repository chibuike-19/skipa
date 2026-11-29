// Skipa home · Profile tab (SH-F10 10.6, D-13, SH-28): one account across every store, in Skipa's
// brand. Guests are offered Register or "I've used Skipa before" (SH-08, Q06).
import { unwrap } from '@skipa/api-client';
import { Avatar, Button, Icon, SkipaHeader } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';

import { useTabViewed } from '../../analytics.ts';
import { api } from '../../api.ts';
import { CARD, StarsBadge, StoreMark } from '../../features/home/bits.tsx';
import { en } from '../../i18n/en.ts';
import { useSession, useSignOut, type Shopper } from '../../session.tsx';

export const starsQuery = {
  queryKey: ['account', 'stars'] as const,
  queryFn: () => unwrap(api.GET('/v1/me/stars')),
};

const ROW =
  't-body-strong flex min-h-[52px] items-center gap-3 border-b border-subtle px-[14px] text-primary no-underline last:border-b-0';

/** Replays the Skipa home tour (D-22). */
function TourRow() {
  return (
    <Link to="/" search={{ tour: 'replay' }} className={ROW}>
      <Icon glyph="help" size={22} />
      <span className="flex-1">{en.tour.replay}</span>
      <Icon glyph="chevron-right" size={18} />
    </Link>
  );
}

function Registered({ shopper }: { shopper: Shopper }) {
  const navigate = useNavigate();
  const signOut = useSignOut();
  const stars = useQuery(starsQuery);
  return (
    <>
      <div className="flex items-center gap-[14px]">
        <div className="relative">
          <Avatar avatar={shopper.avatar} size={72} />
          <Link
            to="/profile/avatar"
            aria-label={en.profile.changeAvatar}
            className="absolute -right-1 -bottom-1 flex size-[32px] items-center justify-center rounded-full border border-default bg-surface text-skipa-primary"
          >
            <Icon glyph="edit" size={16} />
          </Link>
        </div>
        <span className="flex flex-col items-start gap-[2px]">
          <b className="t-h2">{shopper.name}</b>
          <span className="t-caption text-muted">{shopper.phoneMasked}</span>
          <StarsBadge count={shopper.starsTotal} />
        </span>
      </div>
      <nav aria-label={en.profile.menuLabel} className={`${CARD} flex flex-col`}>
        <Link to="/profile/receipts" className={ROW}>
          <Icon glyph="receipt" size={22} />
          <span className="flex-1">{en.profile.receipts}</span>
          <Icon glyph="chevron-right" size={18} />
        </Link>
        <TourRow />
      </nav>
      {(stars.data?.byStore.length ?? 0) > 0 && (
        <section aria-labelledby="your-stores" className="flex flex-col gap-2">
          <h2 id="your-stores" className="t-label m-0">
            {en.profile.yourStores}
          </h2>
          <ul className="m-0 flex list-none gap-[10px] overflow-x-auto p-0">
            {stars.data?.byStore.map((s) => (
              <li
                key={s.organisationId}
                className={`${CARD} flex w-[88px] flex-none flex-col items-center gap-1 px-1 py-[10px]`}
              >
                <StoreMark name={s.storeName} logoUrl={null} size={32} />
                <span className="t-micro text-center">{s.storeName}</span>
                <span className="t-micro font-medium text-muted">
                  {en.profile.storeStars(s.stars)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-auto">
        <Button
          variant="tertiary"
          size="md"
          full
          label={en.profile.signOut}
          loading={signOut.isPending}
          onClick={() => {
            signOut.mutate(undefined, { onSettled: () => void navigate({ to: '/' }) });
          }}
        />
      </div>
    </>
  );
}

function Guest() {
  const navigate = useNavigate();
  return (
    <>
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="flex size-[72px] items-center justify-center rounded-full bg-sunken text-secondary">
          <Icon glyph="user" size={36} />
        </span>
        <h2 className="t-h2 m-0">{en.profile.guestTitle}</h2>
        <p className="t-body m-0 text-secondary">{en.profile.guestBody}</p>
        <Button
          size="lg"
          full
          label={en.profile.register}
          onClick={() => void navigate({ to: '/register' })}
        />
        <Button
          variant="tertiary"
          size="lg"
          full
          label={en.profile.usedBefore}
          onClick={() => void navigate({ to: '/sign-in' })}
        />
      </div>
      <nav aria-label={en.profile.guestLabel} className={`${CARD} flex flex-col`}>
        <Link to="/profile/receipts" className={ROW}>
          <Icon glyph="receipt" size={22} />
          <span className="flex-1">{en.profile.receiptsOnPhone}</span>
          <Icon glyph="chevron-right" size={18} />
        </Link>
        <TourRow />
      </nav>
    </>
  );
}

function Profile() {
  useTabViewed('profile');
  const { shopper } = useSession();
  return (
    <>
      <SkipaHeader title={en.profile.title} />
      <main className="flex flex-1 flex-col gap-4 p-4">
        {shopper === null ? <Guest /> : <Registered shopper={shopper} />}
      </main>
    </>
  );
}

export const Route = createFileRoute('/_tabs/profile')({ component: Profile });
