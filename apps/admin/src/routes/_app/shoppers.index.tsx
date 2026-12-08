// Shoppers (SA-Shoppers search, PRD 11.1, RB-05): find a shopper by a full phone number or a
// receipt number. Names and numbers stay masked; opening one asks for a reason first (the gate),
// which is logged and shown to the head office of each store the shopper uses.
// Each row has the shopper's last visit (gap 84).
import { ApiError } from '@skipa/api-client';
import { Button, Icon, SkeletonTable, State, StatusChip, Table, TextField } from '@skipa/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import { GateDialog } from '../../features/shoppers/Dialogs.tsx';
import { accessGrants } from '../../features/shoppers/grants.ts';
import {
  searchOf,
  shopperSearchQuery,
  type ShopperAdmin,
} from '../../features/shoppers/shoppers.ts';
import { en } from '../../i18n/en.ts';
import { phone, watDate } from '../../lib/format.ts';

const t = en.shoppers;

export function ShopperStatus({ status }: { status: ShopperAdmin['status'] }) {
  return status === 'active' ? (
    <StatusChip status="live" size="sm" label={t.status.active} />
  ) : status === 'suspended' ? (
    <StatusChip status="suspended" size="sm" label={t.status.suspended} />
  ) : (
    <StatusChip status="draft" size="sm" label={t.status.deleted} />
  );
}

function Shoppers() {
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState<ReturnType<typeof searchOf>>(null);
  const [gate, setGate] = useState<string | null>(null);
  const results = useQuery({
    ...shopperSearchQuery(search ?? { receiptNumber: '' }),
    enabled: search !== null,
  });
  const badPhone =
    results.error instanceof ApiError &&
    results.error.code === 'SYS-400' &&
    results.error.detail('field') === 'phone';

  const open = (id: string) => {
    if (accessGrants.get(id) !== undefined)
      void navigate({ to: '/shoppers/$shopperId', params: { shopperId: id } });
    else setGate(id);
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="t-d-h1 m-0">{t.title}</h1>
        <span className="t-d-body text-secondary">{t.sub}</span>
      </div>

      <form
        role="search"
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(searchOf(typed));
        }}
      >
        <TextField
          kind="search"
          className="w-full max-w-[420px]"
          label={t.search}
          placeholder={t.searchPlaceholder}
          hint={t.hint}
          autoComplete="off"
          value={typed}
          {...(badPhone ? { error: t.badPhone } : {})}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
        <Button type="submit" label={t.find} className="mb-[26px]" />
      </form>

      {search === null ? null : results.isError && !badPhone ? (
        <ErrorScreen
          error={results.error}
          onRetry={() => void results.refetch()}
          onHome={() => void navigate({ to: '/' })}
        />
      ) : results.isPending && !badPhone ? (
        <SkeletonTable label={t.loading} rows={2} />
      ) : badPhone ? null : (
        <Table
          caption={t.caption}
          rows={results.data?.data ?? []}
          rowKey={(s) => s.id}
          minWidth={820}
          empty={<State art="inbox" title={t.noMatch} body={t.noMatchBody} />}
          columns={[
            {
              id: 'shopper',
              header: t.columns.shopper,
              cell: (s) => (
                <span className="inline-flex items-center gap-2">
                  {(s.phone === null || s.phone === undefined) && (
                    <Icon glyph="lock" size={14} className="text-muted" />
                  )}
                  <b className="t-d-label">{s.name ?? '—'}</b>
                </span>
              ),
            },
            {
              id: 'phone',
              header: t.columns.phone,
              cell: (s) => (typeof s.phone === 'string' ? phone(s.phone) : s.phoneMasked),
            },
            {
              id: 'stores',
              header: t.columns.stores,
              align: 'right',
              cell: (s) => String(s.storesVisited ?? '—'),
            },
            {
              id: 'receipts',
              header: t.columns.receipts,
              align: 'right',
              cell: (s) => String(s.receipts),
            },
            { id: 'stars', header: t.columns.stars, align: 'right', cell: (s) => String(s.stars) },
            {
              id: 'last',
              header: t.columns.last,
              cell: (s) =>
                s.lastVisitAt === undefined || s.lastVisitAt === null
                  ? t.never
                  : watDate(s.lastVisitAt),
            },
            {
              id: 'status',
              header: t.columns.status,
              cell: (s) => <ShopperStatus status={s.status} />,
            },
            {
              id: 'open',
              header: '',
              align: 'right',
              cell: (s) => (
                <Button
                  variant="link"
                  size="sm"
                  label={t.open}
                  aria-label={t.openLabel(s.phoneMasked)}
                  onClick={() => {
                    open(s.id);
                  }}
                />
              ),
            },
          ]}
        />
      )}
      <span className="t-d-caption text-muted">{t.gateNote}</span>

      {gate !== null && (
        <GateDialog
          shopperId={gate}
          onClose={() => {
            setGate(null);
          }}
          onOpened={() => {
            const id = gate;
            setGate(null);
            void navigate({ to: '/shoppers/$shopperId', params: { shopperId: id } });
          }}
        />
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app/shoppers/')({ component: Shoppers });
