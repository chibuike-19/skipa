// Catalogue (Store-B09, SD-Catalogue, CT-01–09): what shoppers can buy with Skipa, per branch.
// Three tabs: categories with a switch per branch (head office sees every branch side by side),
// products to fix (weights typed or imported; barcodes and prices fixed in the POS), and custom
// categories. Switching on at a pilot store asks for the loss baseline (CT-08). Store managers and
// head office both change the catalogue (catalogue.update); every change is logged with a reason.
// Each category shows its product count and readiness out of the total, and the price threshold
// (a branch setting, Settings · Flagging rules, the same for every category).
//
// Not built: weighing a sample to capture a weight (no scale on the web).
import { Button, Feedback, SkeletonTable, State, Tabs } from '@skipa/ui';
import { formatNaira, kobo } from '@skipa/domain/money';
import { useQueries, useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { ErrorScreen } from '../../errors.tsx';
import {
  categoriesQuery,
  READINESS,
  toFix,
  type Category,
  type Product,
} from '../../features/catalogue/catalogue.ts';
import { CategoryTable } from '../../features/catalogue/CategoryTable.tsx';
import { ProductPanel } from '../../features/catalogue/ProductPanel.tsx';
import { ProductsTab, type Show } from '../../features/catalogue/ProductsTab.tsx';
import { SwitchDialog } from '../../features/catalogue/SwitchDialog.tsx';
import { settingsQuery } from '../../features/settings/settings.ts';
import { useBranchScope } from '../../features/shell/branch.tsx';
import { useFlash } from '../../features/shell/flash.ts';
import { en } from '../../i18n/en.ts';
import { useStaff } from '../../session.ts';

const c = en.catalogue;

type Tab = 'categories' | 'products' | 'custom';
const TABS: readonly Tab[] = ['categories', 'products', 'custom'];

interface Search {
  tab?: Tab;
  categoryId?: string;
  show?: Show;
}

type Switching = { category: Category; branch: { id: string; name: string }; on: boolean };

function CataloguePage() {
  const staff = useStaff();
  const scope = useBranchScope();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const tab = search.tab ?? 'categories';
  const categories = useQuery(categoriesQuery());
  const [switching, setSwitching] = useState<Switching | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [done, setDone] = useFlash();
  const shown =
    scope.branchId === null
      ? scope.branches
      : scope.branches.filter((b) => b.id === scope.branchId);
  const settings = useQueries({ queries: shown.map((b) => settingsQuery(b.id)) });

  if (staff === null) return null;
  const all = categories.data ?? [];
  // The price threshold at each branch shown: one amount if they agree, else each branch's.
  const amounts = settings.map((q, i) => {
    const v = q.data;
    if (v === undefined) return null;
    return {
      branch: shown[i]?.name ?? '',
      text:
        v.rulePriceThresholdEnabled === false
          ? c.categories.thresholdOff
          : formatNaira(kobo(v.priceThresholdKobo ?? 0)),
    };
  });
  const threshold = amounts.some((a) => a === null)
    ? null
    : new Set(amounts.map((a) => a?.text)).size === 1
      ? (amounts[0]?.text ?? null)
      : amounts.map((a) => c.categories.thresholdAt(a?.branch ?? '', a?.text ?? '')).join(' · ');
  const toFixTotal = all.reduce((n, x) => n + toFix(x), 0);
  const branches = shown;
  const where = scope.branchId === null ? en.live.allBranches(scope.branches.length) : scope.name;

  const go = (next: Search) => {
    void navigate({ to: '/catalogue', search: next, replace: true });
  };

  const panel = () => {
    if (categories.isError)
      return (
        <ErrorScreen
          error={categories.error}
          onRetry={() => void categories.refetch()}
          onHome={() => void categories.refetch()}
        />
      );
    if (tab === 'products')
      return (
        <ProductsTab
          categories={all}
          categoryId={search.categoryId}
          show={search.show ?? 'missing_weight'}
          branchId={scope.branchId}
          toFixTotal={toFixTotal}
          onFilter={(next) => {
            go({ tab: 'products', ...next });
          }}
          onOpen={setProduct}
          onDone={setDone}
        />
      );
    const custom = tab === 'custom';
    const rows = custom ? all.filter((x) => x.kind === 'custom') : all;
    return (
      <>
        <p className="t-d-body m-0 text-secondary">
          {custom ? c.custom.intro : c.categories.intro(where)}
        </p>
        {categories.isPending ? (
          <SkeletonTable label={c.loading} rows={6} />
        ) : (
          <CategoryTable
            categories={rows}
            branches={branches}
            caption={custom ? c.custom.caption : c.categories.caption}
            threshold={threshold}
            empty={
              custom ? (
                <State art="inbox" title={c.custom.empty.title} body={c.custom.empty.body} />
              ) : (
                <State
                  art="inbox"
                  title={c.categories.empty.title}
                  body={c.categories.empty.body}
                />
              )
            }
            onSwitch={(category, branch, on) => {
              setSwitching({ category, branch, on });
            }}
          />
        )}
        {threshold !== null && !custom && (
          <span className="t-d-caption text-muted">{c.categories.thresholdNote}</span>
        )}
      </>
    );
  };

  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="t-d-h1 m-0">{c.title}</h1>
          <span className="t-d-body text-secondary">{c.sub}</span>
        </div>
        <Button
          size="sm"
          icon="plus"
          label={c.newCustom}
          onClick={() => {
            void navigate({ to: '/catalogue/categories/new' });
          }}
        />
      </div>
      {done !== null && <Feedback kind="toast" tone="success" title={done} />}
      <Tabs
        label={c.tabsLabel}
        items={TABS.map((x) => ({
          value: x,
          label: c.tabs[x],
          ...(x === 'products' && categories.isSuccess ? { count: toFixTotal } : {}),
        }))}
        value={tab}
        onValueChange={(next) => {
          go(next === 'categories' ? {} : { tab: next as Tab });
        }}
      >
        <div className="flex flex-col gap-4">{panel()}</div>
      </Tabs>

      {switching !== null && (
        <SwitchDialog
          key={`${switching.category.id}-${switching.branch.id}`}
          category={switching.category}
          branch={switching.branch}
          on={switching.on}
          pilot={staff.plan === 'pilot'}
          onClose={() => {
            setSwitching(null);
          }}
          onDone={(message) => {
            setSwitching(null);
            setDone(message);
          }}
        />
      )}
      {product !== null && (
        <ProductPanel
          key={product.id}
          product={product}
          categories={all}
          branchId={scope.branchId}
          onClose={() => {
            setProduct(null);
          }}
          onDone={(message) => {
            setProduct(null);
            setDone(message);
          }}
        />
      )}
    </main>
  );
}

const SHOWS: readonly Show[] = ['all', 'not_ready', ...READINESS];

export const Route = createFileRoute('/_app/catalogue/')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(TABS.includes(s.tab as Tab) && s.tab !== 'categories' ? { tab: s.tab as Tab } : {}),
    ...(typeof s.categoryId === 'string' && /^[0-9a-f-]{36}$/i.test(s.categoryId)
      ? { categoryId: s.categoryId }
      : {}),
    ...(SHOWS.includes(s.show as Show) ? { show: s.show as Show } : {}),
  }),
  component: CataloguePage,
});
