// Categories with a switch for each branch shown (SD-Catalogue "Categories", CT-01, CT-06): the
// check level, what is ready and what stops the rest, and a way to the products to fix. The
// switch opens a dialog that asks why (and, at pilot stores, for the loss baseline).
import { StatusChip, Table, Toggle, type TableColumn } from '@skipa/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { en } from '../../i18n/en.ts';
import { toFix, type Category } from './catalogue.ts';

const c = en.catalogue;
const t = c.categories;

/** Every product in the category (gap 29), or the buckets added up where the API has no total. */
function totalOf(x: Category): number {
  const r = x.readiness;
  if (r === undefined) return 0;
  return (
    r.total ??
    r.ready +
      r.missingWeight +
      r.missingBarcode +
      r.tillOnly +
      (r.variablePrice ?? 0) +
      (r.soldByWeight ?? 0)
  );
}

function readinessLine(x: Category): string {
  const r = x.readiness;
  if (r === undefined) return '';
  const total = totalOf(x);
  const parts = [
    c.readiness.readyOf(r.ready, total),
    ...(r.missingWeight > 0 ? [c.readiness.missingWeight(r.missingWeight)] : []),
    ...(r.missingBarcode > 0 ? [c.readiness.missingBarcode(r.missingBarcode)] : []),
    ...((r.variablePrice ?? 0) > 0 ? [c.readiness.variablePrice(r.variablePrice ?? 0)] : []),
    ...((r.soldByWeight ?? 0) > 0 ? [c.readiness.soldByWeight(r.soldByWeight ?? 0)] : []),
    ...(r.tillOnly > 0 ? [c.readiness.tillOnly(r.tillOnly)] : []),
    ...(r.outOfStock > 0 ? [c.readiness.outOfStock(r.outOfStock)] : []),
  ];
  return total === 0 ? c.readiness.none : parts.join(' · ');
}

/** The share of the category that is ready, as a bar (decorative; the text says the same). */
function ReadyBar({ x }: { x: Category }) {
  const r = x.readiness;
  const total = totalOf(x);
  if (r === undefined || total === 0) return null;
  return (
    <span aria-hidden className="flex h-[6px] w-[160px] overflow-hidden rounded-pill bg-sunken">
      <span className="bg-status-success" style={{ width: `${(r.ready / total) * 100}%` }} />
      <span
        className="bg-status-warning"
        style={{ width: `${((r.missingWeight + r.missingBarcode) / total) * 100}%` }}
      />
    </span>
  );
}

export function CategoryTable({
  categories,
  branches,
  caption,
  empty,
  threshold,
  onSwitch,
}: {
  /** The price threshold (gap 28): a branch setting, the same for every category. */
  threshold: string | null;
  categories: Category[];
  /** The branches to show a switch for (one, or every branch for head office). */
  branches: { id: string; name: string }[];
  caption: string;
  empty: ReactNode;
  onSwitch: (category: Category, branch: { id: string; name: string }, on: boolean) => void;
}) {
  const columns: TableColumn<Category>[] = [
    {
      id: 'category',
      header: t.columns.category,
      cell: (x) => (
        <span className="flex flex-col">
          <b className="t-d-label">{x.name}</b>
          <span className="t-d-caption text-muted">{c.kinds[x.kind]}</span>
        </span>
      ),
    },
    ...branches.map((b): TableColumn<Category> => ({
      id: `at-${b.id}`,
      header: t.columns.at(b.name),
      cell: (x) => {
        const on = x.branches.find((s) => s.branchId === b.id)?.active ?? false;
        return (
          <Toggle
            className="min-h-0"
            label={<span className="sr-only">{t.switchFor(x.name, b.name)}</span>}
            checked={on}
            onCheckedChange={(next) => {
              onSwitch(x, b, next);
            }}
          />
        );
      },
    })),
    {
      id: 'level',
      header: t.columns.level,
      cell: (x) =>
        x.checkLevel === 'extra' ? (
          <StatusChip status="flagged" size="sm" label={c.levels.extra} />
        ) : (
          <StatusChip status="draft" size="sm" label={c.levels.standard} />
        ),
    },
    {
      id: 'products',
      header: t.columns.products,
      align: 'right',
      cell: (x) => <span className="tabular-nums">{t.productCount(totalOf(x))}</span>,
    },
    {
      id: 'readiness',
      header: t.columns.readiness,
      cell: (x) => (
        <span className="flex flex-col gap-1 whitespace-normal">
          <ReadyBar x={x} />
          <span className="t-d-caption text-secondary">{readinessLine(x)}</span>
        </span>
      ),
    },
    ...(threshold === null
      ? []
      : [
          {
            id: 'threshold',
            header: t.columns.threshold,
            cell: () => (
              <span className="t-d-caption inline-block max-w-[160px] whitespace-normal">
                {threshold}
              </span>
            ),
          },
        ]),
    {
      id: 'actions',
      header: t.columns.actions,
      align: 'right',
      cell: (x) => {
        const n = toFix(x);
        const show =
          (x.readiness?.missingWeight ?? 0) > 0
            ? ('missing_weight' as const)
            : (x.readiness?.missingBarcode ?? 0) > 0
              ? ('missing_barcode' as const)
              : ('all' as const);
        return (
          <span className="flex justify-end gap-3">
            {x.kind === 'custom' && (
              <Link
                to="/catalogue/categories/$categoryId"
                params={{ categoryId: x.id }}
                aria-label={t.editFor(x.name)}
                className="t-d-label text-link"
              >
                {t.edit}
              </Link>
            )}
            <Link
              to="/catalogue"
              search={{ tab: 'products', categoryId: x.id, show }}
              aria-label={n > 0 ? t.fixFor(n, x.name) : t.productsFor(x.name)}
              className="t-d-label text-link"
            >
              {n > 0 ? t.fix(n) : t.products}
            </Link>
          </span>
        );
      },
    },
  ];
  return (
    <Table
      caption={caption}
      columns={columns}
      rows={categories}
      rowKey={(x) => x.id}
      minWidth={threshold === null ? 980 : 1100}
      empty={empty}
    />
  );
}
