// Store page (SH-F10 10.4, D-11): one branch in its own brand. Shopping still starts only at the
// entrance QR (SH-01), so the main action opens the QR scanner.
import { unwrap } from '@skipa/api-client';
import { openingToday } from '@skipa/domain/time';
import { Button, Feedback, Icon, StatusChip } from '@skipa/ui';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';

import { api } from '../api.ts';
import { StoreCover, StoreFrame } from '../features/home/StoreFrame.tsx';
import { en } from '../i18n/en.ts';

export const branchQuery = (branchId: string) =>
  queryOptions({
    queryKey: ['branch', branchId],
    queryFn: () => unwrap(api.GET('/v1/branches/{branchId}', { params: { path: { branchId } } })),
    // Brand JSON: stale-while-revalidate (brief §10).
    staleTime: 5 * 60_000,
  });

function socialLinks(links: unknown): { label: string; href: string }[] {
  if (typeof links !== 'object' || links === null) return [];
  const out: { label: string; href: string }[] = [];
  for (const [key, href] of Object.entries(links as Record<string, unknown>)) {
    if (typeof href !== 'string' || !href.startsWith('https://')) continue;
    out.push({ label: key === 'instagram' ? en.storePage.instagram : en.storePage.website, href });
  }
  return out;
}

function StorePage() {
  const { branchId } = Route.useParams();
  const { data: b } = useSuspenseQuery(branchQuery(branchId));
  const navigate = useNavigate();
  const router = useRouter();
  const hours = openingToday(b.openingHours, new Date());
  const links = socialLinks(b.brand.socialLinks);
  const contact = [b.serviceDesk, b.phone].filter((x) => x !== undefined && x !== '').join(' · ');
  return (
    <StoreFrame
      brand={b.brand}
      onBack={() => {
        router.history.back();
      }}
    >
      <StoreCover url={b.brand.coverUrl} />
      <main className="flex flex-1 flex-col gap-[14px] p-4">
        <div className="flex flex-col items-start gap-[6px]">
          <h1 className="t-h1 m-0">{`${b.storeName}, ${b.branchName}`}</h1>
          <StatusChip
            status={b.skipaStatus === 'on' ? 'live' : 'paused'}
            label={
              b.skipaStatus === 'on'
                ? en.storePage.live
                : b.skipaStatus === 'off'
                  ? en.storePage.off
                  : en.storePage.unavailable
            }
          />
        </div>
        <dl className="t-body m-0 grid grid-cols-[24px_minmax(0,1fr)] items-start gap-x-3 gap-y-[10px]">
          {b.address !== undefined && (
            <>
              <dt>
                <Icon glyph="pin" size={20} label={en.storePage.labels.address} />
              </dt>
              <dd className="m-0">{b.address}</dd>
            </>
          )}
          <dt>
            <Icon glyph="clock" size={20} label={en.storePage.labels.hours} />
          </dt>
          <dd className="m-0">
            {hours.today === 'Closed'
              ? en.storePage.closedToday
              : en.storePage.hoursToday(hours.today)}
          </dd>
          {contact !== '' && (
            <>
              <dt>
                <Icon glyph="support" size={20} label={en.storePage.labels.contact} />
              </dt>
              <dd className="m-0">{contact}</dd>
            </>
          )}
          {links.length > 0 && (
            <>
              <dt>
                <Icon glyph="store" size={20} label={en.storePage.labels.online} />
              </dt>
              <dd className="m-0 flex gap-2">
                {links.map((l, i) => (
                  <span key={l.href}>
                    {i > 0 && ' · '}
                    <a href={l.href} target="_blank" rel="noreferrer">
                      {l.label}
                    </a>
                  </span>
                ))}
              </dd>
            </>
          )}
        </dl>
        <Feedback
          kind="alert"
          tone="neutral"
          title={en.storePage.startTitle}
          body={en.storePage.startBody}
        />
      </main>
      <div className="grid grid-cols-2 gap-2 px-4 pb-2">
        {b.address !== undefined ? (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.storeName}, ${b.address}`)}`}
            target="_blank"
            rel="noreferrer"
            className="flex h-[56px] items-center justify-center gap-2 rounded-md border-[1.5px] border-brand-primary bg-surface text-[17px]/[24px] font-semibold text-brand-primary-text no-underline"
          >
            <Icon glyph="pin" size={20} />
            {en.storePage.directions}
          </a>
        ) : (
          <span />
        )}
        <Button
          size="lg"
          full
          icon="scan"
          label={en.storePage.imHere}
          onClick={() => void navigate({ to: '/scan-store' })}
        />
      </div>
    </StoreFrame>
  );
}

export const Route = createFileRoute('/stores/$branchId')({
  loader: ({ context, params }) => context.queryClient.query(branchQuery(params.branchId)),
  component: StorePage,
});
