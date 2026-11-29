// Skipa home · Stores tab (SH-F10 10.3, D-11, SH-26): search Skipa stores by name or area, or sort
// by distance with Near me. Distance is worked out on the phone; the position never leaves it
// (NF-29: the API only ever receives the typed text).
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import {
  Button,
  Feedback,
  Icon,
  SkeletonRows,
  SkipaHeader,
  StatusChip,
  TextField,
  cx,
} from '@skipa/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { track, useTabViewed } from '../../analytics.ts';
import { api } from '../../api.ts';
import { CARD, StoreMark } from '../../features/home/bits.tsx';
import { en } from '../../i18n/en.ts';
import { closingTime, kmText } from '../../lib/format.ts';
import { distanceKm, useLocation, type Point } from '../../lib/geo.ts';

type Store = Schema<'StoreSearchResult'>;

export const storesQuery = (q: string) => ({
  queryKey: ['stores', q] as const,
  queryFn: () => unwrap(api.GET('/v1/stores', { params: { query: q === '' ? {} : { q } } })),
  staleTime: 60_000,
});

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => {
      setV(value);
    }, ms);
    return () => {
      clearTimeout(t);
    };
  }, [value, ms]);
  return v;
}

const km = (store: Store, at: Point | null): number | null =>
  at === null ||
  store.latitude === null ||
  store.latitude === undefined ||
  store.longitude === null ||
  store.longitude === undefined
    ? null
    : distanceKm(at, { latitude: store.latitude, longitude: store.longitude });

function meta(store: Store, distance: number | null): string {
  const parts: string[] = [];
  if (distance !== null) parts.push(en.stores.km(kmText(distance)));
  if (store.skipaStatus === 'off') parts.push(en.stores.off);
  else if (store.openNow === true) {
    const close = closingTime(store.openingHoursToday ?? '');
    parts.push(close === null ? en.stores.openNow : en.stores.openUntil(close));
  } else if (store.openNow === false) parts.push(en.stores.closed);
  return parts.join(' · ');
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'inline-flex h-[40px] items-center gap-[6px] rounded-pill border-[1.5px] px-[14px] text-[13px]/[18px] font-semibold',
        on
          ? 'border-skipa-primary bg-(--indigo-100) text-skipa-primary'
          : 'border-default bg-surface text-primary',
      )}
    >
      {children}
    </button>
  );
}

function StoreRow({ store, distance }: { store: Store; distance: number | null }) {
  return (
    <li>
      <Link
        to="/stores/$branchId"
        params={{ branchId: store.branchId }}
        className={`${CARD} flex items-start gap-3 px-[14px] py-3 text-primary no-underline`}
      >
        <StoreMark name={store.storeName} logoUrl={store.logoUrl} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <b className="t-body-strong">{`${store.storeName} · ${store.branchName}`}</b>
          <span className="t-caption text-secondary">{meta(store, distance)}</span>
          <StatusChip status={store.skipaStatus === 'on' ? 'live' : 'paused'} size="sm" />
        </span>
      </Link>
    </li>
  );
}

function AskLocation({ onUse, onSearch }: { onUse: () => void; onSearch: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[14px] text-center">
      <span className="flex size-[88px] items-center justify-center rounded-full bg-(--indigo-100) text-skipa-primary">
        <Icon glyph="pin" size={44} />
      </span>
      <h2 className="t-h2 m-0">{en.stores.locationTitle}</h2>
      <p className="t-body m-0 text-secondary">{en.stores.locationBody}</p>
      <Button
        variant="pay"
        size="lg"
        full
        icon="pin"
        label={en.stores.useLocation}
        onClick={onUse}
      />
      <Button
        variant="tertiary"
        size="lg"
        full
        label={en.stores.searchInstead}
        onClick={onSearch}
      />
    </div>
  );
}

function Stores() {
  useTabViewed('stores');
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 300);
  const [nearMe, setNearMe] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const { location, locate } = useLocation();
  const here = location.status === 'ready' ? location.position : null;

  const results = useQuery({ ...storesQuery(q), placeholderData: keepPreviousData });
  // No match: say how far the nearest store is, when we know where the shopper is.
  const all = useQuery({
    ...storesQuery(''),
    enabled: here !== null && q !== '' && results.data?.length === 0,
  });

  const sorted = (results.data ?? [])
    .filter((s) => !openNow || s.openNow === true)
    .map((s) => ({ store: s, distance: km(s, here) }))
    .sort((a, b) =>
      nearMe && a.distance !== null && b.distance !== null ? a.distance - b.distance : 0,
    );

  // store_search_performed: once per search the shopper sees (never the location itself).
  const queryType = nearMe && here !== null ? 'near_me' : 'name_or_area';
  const count = results.isSuccess && !results.isPlaceholderData ? sorted.length : null;
  useEffect(() => {
    if (count === null || (q === '' && queryType === 'name_or_area')) return;
    track(
      'store_search_performed',
      { query_type: queryType, result_count: count },
      { screen: 'stores' },
    );
  }, [q, queryType, count]);

  const asking = nearMe && (location.status === 'idle' || location.status === 'locating');
  const offline = results.error instanceof ApiError && results.error.kind === 'network';
  const nearest = (all.data ?? [])
    .map((s) => ({ s, d: km(s, here) }))
    .filter((x): x is { s: Store; d: number } => x.d !== null)
    .sort((a, b) => a.d - b.d)[0];

  return (
    <>
      <SkipaHeader title={en.stores.title} />
      <main className="flex flex-1 flex-col gap-3 p-4">
        <TextField
          ref={input}
          kind="search"
          label={en.stores.searchLabel}
          placeholder={en.stores.searchPlaceholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          autoComplete="off"
          enterKeyHint="search"
        />
        <div className="flex flex-wrap gap-2">
          <Chip
            on={nearMe}
            onClick={() => {
              setNearMe(!nearMe);
            }}
          >
            <Icon glyph="pin" size={16} />
            {en.stores.nearMe}
          </Chip>
          <Chip
            on={openNow}
            onClick={() => {
              setOpenNow(!openNow);
            }}
          >
            {en.stores.openNow}
          </Chip>
        </div>
        {location.status === 'denied' && nearMe && (
          <Feedback kind="alert" tone="warning" title={en.stores.locationDenied} />
        )}
        {offline && <Feedback kind="alert" tone="info" title={en.stores.offline} />}
        {asking ? (
          location.status === 'locating' ? (
            <SkeletonRows rows={3} label={en.stores.locating} />
          ) : (
            <AskLocation
              onUse={locate}
              onSearch={() => {
                setNearMe(false);
                input.current?.focus();
              }}
            />
          )
        ) : results.isPending ? (
          <SkeletonRows rows={3} label={en.stores.loading} />
        ) : sorted.length === 0 && !offline ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <span className="flex size-[80px] items-center justify-center rounded-full bg-sunken">
              <Icon glyph="search" size={40} />
            </span>
            <h2 className="t-h2 m-0">{en.stores.emptyTitle(q)}</h2>
            <p className="t-body m-0 text-secondary">
              {nearest === undefined
                ? en.stores.emptyBody
                : en.stores.emptyNearest(
                    `${nearest.s.storeName} ${nearest.s.branchName}`,
                    en.stores.km(kmText(nearest.d)),
                  )}
            </p>
            {(q !== '' || openNow) && (
              <Button
                variant="secondary"
                size="lg"
                label={en.stores.showAll}
                onClick={() => {
                  setText('');
                  setOpenNow(false);
                }}
              />
            )}
          </div>
        ) : (
          <>
            <p className="t-caption m-0 text-muted" aria-live="polite">
              {en.stores.count(sorted.length, nearMe && here !== null)}
            </p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {sorted.map(({ store, distance }) => (
                <StoreRow key={store.branchId} store={store} distance={distance} />
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}

export const Route = createFileRoute('/_tabs/stores')({ component: Stores });
