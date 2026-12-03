// Shoppers and stars (Store-B, SD-Shoppers; ST-09, Q12): registered shoppers who have paid at the
// store, most visits first, with the stars they hold here; filter by the canvas's star ranges;
// 50 at a time. Head office sees every branch (and may export the list, RB-07); a manager the
// shoppers of their branches. Names are first name and last initial, as the API sends them.
//
// Not shown, for want of contract fields (progress log, F5 gaps): masked phone numbers and the
// consent notice version, the count of shoppers by star range, and the canvas's figures (consented
// shoppers, repeat within 30 days, stars issued, average visits).
import {
  Button,
  Feedback,
  SelectField,
  SkeletonTable,
  State,
  Table,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import {
  shoppersQuery,
  STAR_RANGES,
  type StarRange,
  type StoreShopper,
} from '../../features/shoppers/shoppers.ts';
import { en } from '../../i18n/en.ts';
import { watDate, watTime, watWhen } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const s = en.shoppersPage;

function Shoppers() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const { stars } = Route.useSearch();
  const [now] = useState(() => new Date());
  const list = useInfiniteQuery(shoppersQuery(stars));
  if (staff === null) return null;

  const headOffice = staff.role === 'head_office_admin';
  const mine = scope.branches.filter((b) => staff.branchIds.includes(b.id));
  const where = headOffice ? s.whole : mine.map((b) => b.name).join(', ') || scope.name;
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const setStars = (next: StarRange | undefined) => {
    void navigate({
      to: '/shoppers',
      search: next === undefined ? {} : { stars: next },
      replace: true,
    });
  };

  const columns: TableColumn<StoreShopper>[] = [
    {
      id: 'shopper',
      header: s.columns.shopper,
      cell: (x) => (
        <span className="flex flex-col">
          <b>{x.name}</b>
          <span className="t-d-caption text-muted">{x.shopperRef}</span>
        </span>
      ),
    },
    { id: 'visits', header: s.columns.visits, align: 'right', cell: (x) => String(x.visits) },
    {
      id: 'stars',
      header: s.columns.stars,
      align: 'right',
      cell: (x) => (
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="text-skipa-accent">
            ★
          </span>
          {String(x.stars)}
        </span>
      ),
    },
    {
      id: 'last',
      header: s.columns.last,
      cell: (x) =>
        watDate(x.lastVisitAt) === watDate(now)
          ? s.today(watTime(x.lastVisitAt))
          : watWhen(x.lastVisitAt, now),
    },
  ];

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{s.title}</h1>
          <span className="t-d-body text-secondary">
            {s.sub(where)}
            {list.isSuccess && ` · ${s.shown(rows.length, list.hasNextPage)}`}
          </span>
        </div>
        <div className="flex items-end gap-3">
          <SelectField
            label={s.stars}
            className="w-[200px]"
            value={stars ?? ''}
            onChange={(e) => {
              setStars(e.target.value === '' ? undefined : (e.target.value as StarRange));
            }}
          >
            <option value="">{s.allStars}</option>
            {STAR_RANGES.map((r) => (
              <option key={r} value={r}>
                {s.range(r)}
              </option>
            ))}
          </SelectField>
          {headOffice && <ExportButton datasets={['shoppers']} period="all" />}
        </div>
      </div>
      {list.isError ? (
        <Feedback kind="alert" tone="error" title={describeError(list.error).body} />
      ) : !list.isSuccess ? (
        <SkeletonTable label={s.loading} rows={8} />
      ) : (
        <Table
          caption={s.caption}
          columns={columns}
          rows={rows}
          rowKey={(x) => x.shopperRef}
          minWidth={640}
          empty={
            stars === undefined ? (
              <State art="inbox" title={s.none.title} body={s.none.body} />
            ) : (
              <State
                art="inbox"
                title={s.noneInRange.title}
                body={s.noneInRange.body}
                action={{
                  label: s.noneInRange.clear,
                  variant: 'secondary',
                  onClick: () => {
                    setStars(undefined);
                  },
                }}
              />
            )
          }
          footer={
            list.hasNextPage ? (
              <div className="flex justify-end">
                <Button
                  variant="tertiary"
                  size="sm"
                  label={s.loadMore}
                  loading={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                />
              </div>
            ) : undefined
          }
        />
      )}
      <div className="flex flex-col gap-1">
        <span className="t-d-caption text-muted">{s.rules}</span>
        <span className="t-d-caption text-muted">{s.privacy}</span>
      </div>
    </main>
  );
}

export const Route = createFileRoute('/_app/shoppers')({
  validateSearch: (q: Record<string, unknown>): { stars?: StarRange } =>
    (STAR_RANGES as readonly unknown[]).includes(q.stars) ? { stars: q.stars as StarRange } : {},
  component: Shoppers,
});
