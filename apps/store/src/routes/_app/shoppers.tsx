// Shoppers and stars (Store-B, SD-Shoppers; ST-09, Q12): registered shoppers who have paid at the
// store, most visits first, with the stars they hold here; the canvas's figures, and the count by
// star range, which filters the list; 50 at a time. The list follows the branch in the top bar: head
// office sees every branch or one (and may export the list, RB-07); a manager their branch. Names
// are first name and last initial, as the API sends them.
//
// Not shown (progress log, gaps 62 and 63, left for now by the lead): masked phone numbers, the
// consent notice version and a consented-only list, so the first figure counts every registered
// shopper rather than "Consented shoppers". No name search: the API has none.
import { Button, cx, Feedback, SkeletonTable, State, Table, type TableColumn } from '@skipa/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { describeError } from '../../errors.tsx';
import { ExportButton } from '../../features/exports/ExportButton.tsx';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { Stat } from '../../features/shell/Stat.tsx';
import {
  isStarRange,
  shoppersQuery,
  STAR_RANGES,
  type ShopperSummary,
  type StoreShopper,
} from '../../features/shoppers/shoppers.ts';
import { en } from '../../i18n/en.ts';
import { watDate, watTime, watWhen } from '../../lib/format.ts';
import { useStaff } from '../../session.ts';

const s = en.shoppersPage;

function Figures({ summary }: { summary: ShopperSummary | undefined }) {
  const f = s.figures;
  if (summary === undefined)
    return (
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4" aria-busy>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="sk-skeleton block h-[92px] rounded-lg" />
        ))}
      </div>
    );
  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <Stat
        label={f.shoppers}
        value={summary.shoppers.toLocaleString('en-NG')}
        sub={f.newThisWeek(summary.newThisWeek)}
        tone={summary.newThisWeek > 0 ? 'good' : 'neutral'}
      />
      <Stat
        label={f.repeat}
        value={summary.repeat30dPct === null ? f.none : `${String(summary.repeat30dPct)}%`}
        sub={f.repeatSub}
      />
      <Stat
        label={f.stars}
        value={summary.starsIssuedThisMonth.toLocaleString('en-NG')}
        sub={f.starsSub}
      />
      <Stat
        label={f.visits}
        value={
          summary.avgVisits90d === null
            ? f.none
            : summary.avgVisits90d.toLocaleString('en-NG', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })
        }
        sub={f.visitsSub}
      />
    </div>
  );
}

/** SD-Shoppers "Shoppers by stars": a bar per range; choosing one filters the list. */
function ByStars({
  summary,
  chosen,
  onChoose,
}: {
  summary: ShopperSummary | undefined;
  chosen: string | undefined;
  onChoose: (range: string | undefined) => void;
}) {
  const ranges = summary?.byStars ?? STAR_RANGES.map((range) => ({ range, shoppers: null }));
  const most = Math.max(1, ...ranges.map((r) => r.shoppers ?? 0));
  return (
    <section
      aria-labelledby="by-stars"
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface px-5 py-[18px]"
    >
      <div className="flex flex-col gap-[2px]">
        <h2 id="by-stars" className="t-d-h3 m-0">
          {s.byStars.title}
        </h2>
        <span className="t-d-caption text-muted">{s.byStars.sub}</span>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {ranges.map((r) => {
          const on = chosen === r.range;
          return (
            <li key={r.range}>
              <button
                type="button"
                aria-pressed={on}
                className={cx(
                  'flex w-full cursor-pointer flex-col gap-1 rounded-md border-0 px-2 py-[6px] text-left',
                  on ? 'bg-(--indigo-100)' : 'bg-transparent hover:bg-(--sand-100)',
                )}
                onClick={() => {
                  onChoose(on ? undefined : r.range);
                }}
              >
                <span className="flex justify-between gap-2">
                  <span className="t-d-label">{s.range(r.range)}</span>
                  <span className="t-d-label tabular-nums">
                    {r.shoppers === null ? '' : r.shoppers.toLocaleString('en-NG')}
                  </span>
                </span>
                <span aria-hidden className="h-[6px] w-full rounded-full bg-(--sand-200)">
                  <span
                    className="block h-full rounded-full bg-(--indigo-700)"
                    style={{ width: `${String(Math.round(((r.shoppers ?? 0) / most) * 100))}%` }}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {chosen !== undefined && (
        <Button
          variant="link"
          size="sm"
          label={s.noneInRange.clear}
          onClick={() => {
            onChoose(undefined);
          }}
        />
      )}
    </section>
  );
}

function Shoppers() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const { stars } = Route.useSearch();
  const [now] = useState(() => new Date());
  const list = useInfiniteQuery(shoppersQuery(stars, scope.branchId));
  if (staff === null) return null;

  const headOffice = staff.role === 'head_office_admin';
  const where = scope.branchId === null ? s.whole : scope.name;
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const summary = list.data?.pages[0]?.summary;
  const setStars = (next: string | undefined) => {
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
          {headOffice && <ExportButton datasets={['shoppers']} period="all" />}
        </div>
      </div>
      {!list.isError && <Figures summary={list.isSuccess ? summary : undefined} />}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:gap-6">
        <div className="min-w-0 flex-1">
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
        </div>
        {!list.isError && (
          <aside className="xl:w-[300px] xl:shrink-0">
            <ByStars
              summary={list.isSuccess ? summary : undefined}
              chosen={stars}
              onChoose={setStars}
            />
          </aside>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <span className="t-d-caption text-muted">{s.rules}</span>
        <span className="t-d-caption text-muted">{s.privacy}</span>
      </div>
    </main>
  );
}

export const Route = createFileRoute('/_app/shoppers')({
  validateSearch: (q: Record<string, unknown>): { stars?: string } =>
    isStarRange(q.stars) ? { stars: q.stars } : {},
  component: Shoppers,
});
