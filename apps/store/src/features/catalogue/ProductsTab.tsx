// Products to fix (SD-Catalogue "Products to fix", CT-05, CT-06, CT-07): products by what stops
// them being sold through Skipa ("All not ready" for everything the product itself lacks). Weights
// are typed in the row or imported from a CSV file, whose result shows once checked; a
// missing barcode, variable price or sale by weight can only be fixed in the POS (CT-05). Settings
// on each row opens the product's settings.
import {
  Button,
  Feedback,
  SelectField,
  SkeletonTable,
  State,
  Table,
  TextField,
  cx,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import {
  parseGrams,
  posFileQuery,
  productsQuery,
  READINESS,
  useCatalogueAction,
  type Category,
  type Product,
  type Readiness,
} from './catalogue.ts';

const c = en.catalogue;
const t = c.products;

export type Show = Readiness | 'all' | 'not_ready';

/** The price at the branch in the top bar, or the range across branches for all branches. */
function priceOf(product: Product, branchId: string | null): string {
  const prices = (product.branchPrices ?? [])
    .filter((x) => branchId === null || x.branchId === branchId)
    .map((x) => x.priceKobo);
  if (prices.length === 0) return '—';
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high ? naira(low) : `${naira(low)}–${naira(high)}`;
}

function WeightCell({ product, onSaved }: { product: Product; onSaved: (m: string) => void }) {
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const action = useCatalogueAction();
  const grams = parseGrams(text);
  const bad = grams === null;
  return (
    <form
      noValidate
      className="flex items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (grams === null) return;
        action.mutate(
          {
            kind: 'update-product',
            productId: product.id,
            patch: { weightGrams: grams, reason: t.weightReason },
          },
          {
            onSuccess: () => {
              onSaved(c.done.weight(product.name));
            },
          },
        );
      }}
    >
      <TextField
        kind="number"
        className="w-[120px]"
        label={<span className="sr-only">{t.weightFor(product.name)}</span>}
        value={text}
        {...(tried && bad
          ? { error: t.weightError }
          : action.error !== null
            ? { error: describeError(action.error).body }
            : {})}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        label={t.saveWeight}
        aria-label={t.saveWeightFor(product.name)}
        loading={action.isPending}
      />
    </form>
  );
}

/** A weights import's outcome once the API has checked it (gap 32). */
function ImportResult({ posFileId, onDismiss }: { posFileId: string; onDismiss: () => void }) {
  const r = c.importResult;
  const file = useQuery(posFileQuery(posFileId));
  const queryClient = useQueryClient();
  const result = file.data?.result;
  const settled = result !== undefined && result !== null;
  useEffect(() => {
    // The weights now applied change what's ready.
    if (settled) void queryClient.invalidateQueries({ queryKey: ['store', 'catalogue'] });
  }, [settled, queryClient]);
  if (file.isError)
    return <Feedback kind="alert" tone="error" title={describeError(file.error).body} />;
  if (!settled)
    return (
      <span role="status" className="t-d-caption text-secondary">
        {r.checking}
      </span>
    );
  return (
    <Feedback
      kind="alert"
      tone={result.rejected > 0 ? 'warning' : 'success'}
      title={r.title(result.applied, result.rejected)}
      {...(result.errors.length === 0
        ? {}
        : {
            body: (
              <span className="flex flex-col gap-1">
                <span>{r.errors}</span>
                <ul className="m-0 pl-5">
                  {result.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
                <span>{r.fix}</span>
              </span>
            ),
          })}
      onDismiss={onDismiss}
      dismissLabel={r.dismiss}
    />
  );
}

function ImportWeights({
  onDone,
  onImported,
}: {
  onDone: (m: string) => void;
  onImported: (posFileId: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const action = useCatalogueAction();
  return (
    <span className="flex flex-col items-end gap-1">
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        aria-label={t.import}
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file === undefined) return;
          action.mutate(
            { kind: 'import-weights', file },
            {
              onSuccess: (r) => {
                const rows = r !== null && 'rowCount' in r ? (r.rowCount ?? 0) : 0;
                onDone(c.done.imported(rows));
                if (r !== null && 'kind' in r && r.kind === 'weights') onImported(r.id);
              },
            },
          );
        }}
      />
      <Button
        variant="secondary"
        size="sm"
        icon="upload"
        label={t.import}
        loading={action.isPending}
        onClick={() => {
          input.current?.click();
        }}
      />
      <span className="t-d-caption text-muted">{t.importHint}</span>
      {action.error !== null && (
        <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
      )}
    </span>
  );
}

export function ProductsTab({
  categories,
  categoryId,
  show,
  branchId,
  toFixTotal,
  onFilter,
  onOpen,
  onDone,
}: {
  categories: readonly Category[];
  categoryId: string | undefined;
  show: Show;
  branchId: string | null;
  toFixTotal: number;
  onFilter: (next: { categoryId?: string; show: Show }) => void;
  onOpen: (product: Product) => void;
  onDone: (message: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [imported, setImported] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(typed.trim());
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, [typed]);

  const products = useInfiniteQuery(
    productsQuery({
      ...(categoryId === undefined ? {} : { categoryId }),
      ...(show === 'all' ? {} : { readiness: show }),
      ...(q === '' ? {} : { q }),
    }),
  );
  const rows = products.data?.pages.flatMap((page) => page.data) ?? [];
  const nameOf = (id: string | null) => categories.find((x) => x.id === id)?.name ?? t.noCategory;

  const columns: TableColumn<Product>[] = [
    {
      id: 'product',
      header: t.columns.product,
      cell: (x) => (
        <span className="flex flex-col whitespace-normal">
          <b className="t-d-label">{x.name}</b>
          {typeof x.posDepartment === 'string' && (
            <span className="t-d-caption text-muted">{x.posDepartment}</span>
          )}
        </span>
      ),
    },
    {
      id: 'barcode',
      header: t.columns.barcode,
      cell: (x) => <span className="font-mono t-d-caption">{x.barcode ?? t.noBarcode}</span>,
    },
    { id: 'category', header: t.columns.category, cell: (x) => nameOf(x.categoryId) },
    {
      id: 'price',
      header: t.columns.price,
      align: 'right',
      cell: (x) => <span className="tabular-nums">{priceOf(x, branchId)}</span>,
    },
    {
      id: 'status',
      header: t.columns.status,
      cell: (x) => (
        <span
          className={cx(
            't-d-caption whitespace-normal',
            x.readiness === 'ready' ? 'text-status-success-text' : 'text-status-warning-text',
          )}
        >
          {t.status[x.readiness]}
        </span>
      ),
    },
    {
      id: 'weight',
      header: t.columns.weight,
      cell: (x) =>
        x.readiness === 'missing_weight' ? (
          <WeightCell key={x.id} product={x} onSaved={onDone} />
        ) : (
          <span className="tabular-nums">
            {typeof x.weightGrams === 'number' ? x.weightGrams.toLocaleString('en-NG') : '—'}
          </span>
        ),
    },
    {
      id: 'actions',
      header: t.columns.actions,
      align: 'right',
      cell: (x) => (
        <Button
          variant="tertiary"
          size="sm"
          label={t.settings}
          aria-label={t.settingsFor(x.name)}
          onClick={() => {
            onOpen(x);
          }}
        />
      ),
    },
  ];

  const chips: { value: Show; label: string }[] = [
    { value: 'all', label: t.all },
    { value: 'not_ready', label: t.notReady },
    ...READINESS.map((r) => ({ value: r, label: t.chips[r] })),
  ];
  const filtered = show !== 'all' || categoryId !== undefined || q !== '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-subtle bg-surface px-5 py-4">
        <span className="t-d-body max-w-[720px]">{t.banner(toFixTotal)}</span>
        <ImportWeights onDone={onDone} onImported={setImported} />
      </div>
      {imported !== null && (
        <ImportResult
          key={imported}
          posFileId={imported}
          onDismiss={() => {
            setImported(null);
          }}
        />
      )}
      <div role="group" aria-label={t.filtersLabel} className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <button
            key={chip.value}
            type="button"
            aria-pressed={chip.value === show}
            onClick={() => {
              onFilter({ ...(categoryId === undefined ? {} : { categoryId }), show: chip.value });
            }}
            className={cx(
              'h-[36px] rounded-pill border-[1.5px] px-[14px] font-ui text-[13px] leading-[18px] font-semibold text-primary outline-none focus-visible:shadow-focus',
              chip.value === show
                ? 'border-(--indigo-700) bg-(--indigo-100)'
                : 'border-default bg-surface',
            )}
          >
            {chip.label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_280px]">
        <TextField
          kind="search"
          label={t.search}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
        <SelectField
          label={t.category}
          value={categoryId ?? ''}
          onChange={(e) => {
            onFilter({
              ...(e.target.value === '' ? {} : { categoryId: e.target.value }),
              show,
            });
          }}
        >
          <option value="">{t.allCategories}</option>
          {categories.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </SelectField>
      </div>
      {products.isError ? (
        <ErrorScreen
          error={products.error}
          onRetry={() => void products.refetch()}
          onHome={() => void products.refetch()}
        />
      ) : products.isPending ? (
        <SkeletonTable label={c.loading} rows={6} />
      ) : (
        <Table
          caption={t.caption}
          columns={columns}
          rows={rows}
          rowKey={(x) => x.id}
          minWidth={980}
          empty={
            filtered && q !== '' ? (
              <State art="inbox" title={t.noMatch.title} body={t.noMatch.body} />
            ) : (
              <State art="inbox" title={t.empty.title} body={t.empty.body} />
            )
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="t-d-caption text-muted">{t.footer}</span>
              <span className="flex items-center gap-3">
                <span className="t-d-caption text-secondary">{t.showing(rows.length)}</span>
                {products.hasNextPage && (
                  <Button
                    variant="tertiary"
                    size="sm"
                    label={t.loadMore}
                    loading={products.isFetchingNextPage}
                    onClick={() => void products.fetchNextPage()}
                  />
                )}
              </span>
            </div>
          }
        />
      )}
    </div>
  );
}
