// Receipts across stores (SH-30, SH-21): every store for registered shoppers, this phone's for
// guests. The store switcher's choice (D-14) preselects that store; "All stores" shows the rest.
// Each row opens its receipt (SH-F05), where a refund can be asked for (SH-22).
import { unwrap } from '@skipa/api-client';
import { Icon, SkeletonRows, SkipaHeader, StatusChip, cx, type Status } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { api } from '../api.ts';
import { CARD } from '../features/home/bits.tsx';
import { en } from '../i18n/en.ts';
import { naira, whenShort } from '../lib/format.ts';
import { useVisits } from '../lib/visits.ts';
import { useSession } from '../session.tsx';

export const visitedStoresQuery = {
  queryKey: ['account', 'visited-stores'] as const,
  queryFn: () => unwrap(api.GET('/v1/me/visited-stores')),
};

const STATUS: Partial<Record<string, Status>> = {
  paid: 'paid',
  exited: 'exited',
  pending: 'pending',
  failed: 'failed',
  refunded: 'refunded',
  refund_requested: 'pending',
  awaiting_head_office: 'pending',
};

function Receipts() {
  const navigate = useNavigate();
  const { shopper } = useSession();
  const { org: switched } = useVisits();
  const stores = useQuery({ ...visitedStoresQuery, enabled: shopper !== null });
  const [org, setOrg] = useState<string | null>(shopper === null ? null : switched);
  const receipts = useQuery({
    queryKey: ['account', 'receipts', { organisationId: org }],
    queryFn: () =>
      unwrap(
        api.GET('/v1/me/receipts', {
          params: { query: org === null ? { limit: 50 } : { organisationId: org, limit: 50 } },
        }),
      ),
  });
  const filters = stores.data ?? [];
  return (
    <>
      <SkipaHeader
        title={en.receipts.title}
        onBack={() => void navigate({ to: '/profile' })}
        copy={{ back: en.header.back }}
      />
      <main className="flex flex-col gap-3 p-4">
        {filters.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {[{ organisationId: null, storeName: en.receipts.allStores }, ...filters].map((s) => (
              <button
                key={s.organisationId ?? 'all'}
                type="button"
                aria-pressed={org === s.organisationId}
                onClick={() => {
                  setOrg(s.organisationId);
                }}
                className={cx(
                  'h-[40px] rounded-pill border-[1.5px] px-[14px] text-[13px]/[18px] font-semibold',
                  org === s.organisationId
                    ? 'border-skipa-primary bg-(--indigo-100) text-skipa-primary'
                    : 'border-default bg-surface text-primary',
                )}
              >
                {s.storeName}
              </button>
            ))}
          </div>
        )}
        {receipts.isPending ? (
          <SkeletonRows rows={4} label={en.receipts.loading} />
        ) : (receipts.data?.data.length ?? 0) === 0 ? (
          <p className="t-body m-0 text-secondary">{en.receipts.empty}</p>
        ) : (
          <ul className={`${CARD} m-0 flex list-none flex-col p-0`}>
            {receipts.data?.data.map((r) => {
              const chip = STATUS[r.status];
              return (
                <li key={r.id} className="border-b border-subtle last:border-b-0">
                  <Link
                    to="/receipts/$receiptId"
                    params={{ receiptId: r.id }}
                    className="flex min-h-[64px] items-center gap-3 px-[14px] py-2 text-primary no-underline"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
                      <span className="t-body-strong">{`${r.storeName} · ${r.branchName}`}</span>
                      <span className="t-caption text-muted">
                        {[
                          whenShort(r.issuedAt),
                          r.receiptNumber,
                          en.receipts.items(r.itemCount ?? 0),
                        ].join(' · ')}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <span className="t-money-sm">{naira(r.totalKobo)}</span>
                      {chip !== undefined && <StatusChip status={chip} size="sm" />}
                    </span>
                    <Icon glyph="chevron-right" size={18} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}

export const Route = createFileRoute('/profile/receipts')({ component: Receipts });
