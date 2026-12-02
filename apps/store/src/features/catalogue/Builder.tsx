// A custom category (SD-Catalogue "Custom category", CT-02, CT-03, CT-04): its name, the products
// in it (found by search or barcode, or whole POS departments when creating), and its check level.
// The level follows the rules: once a product in it needs extra checks, it can't be Standard, and
// a category's floor never goes back down (CT-03). Switching it on per branch happens from
// Categories, where the reason and, at pilot stores, the baseline are asked for.
import {
  Breadcrumbs,
  Button,
  Feedback,
  RadioGroup,
  Segmented,
  SkeletonTable,
  State,
  Table,
  TextArea,
  TextField,
  type RenderLink,
  type TableColumn,
} from '@skipa/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { describeError, ErrorScreen } from '../../errors.tsx';
import { en } from '../../i18n/en.ts';
import { naira } from '../../lib/format.ts';
import { carryFlash } from '../shell/flash.ts';
import {
  categoriesQuery,
  categoryProductsQuery,
  checkFloor,
  fieldError,
  findByBarcodes,
  NAME_MAX,
  nameProblem,
  productsQuery,
  splitCodes,
  useCatalogueAction,
  type Category,
  type CheckLevel,
  type Product,
} from './catalogue.ts';

const c = en.catalogue;
const b = c.builder;

type From = 'search' | 'barcode' | 'already';
type Mode = 'search' | 'barcode' | 'department';

interface Chosen {
  product: Product;
  from: From;
}

function price(p: Product): string {
  const first = p.branchPrices?.[0];
  return first === undefined ? '—' : naira(first.priceKobo);
}

function SearchProducts({
  exclude,
  onAdd,
}: {
  exclude: ReadonlySet<string>;
  onAdd: (p: Product) => void;
}) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(typed.trim());
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, [typed]);
  const results = useInfiniteQuery({ ...productsQuery({ q }), enabled: q !== '' });
  const rows = (results.data?.pages[0]?.data ?? []).filter((p) => !exclude.has(p.id)).slice(0, 8);
  return (
    <div className="flex flex-col gap-2">
      <TextField
        kind="search"
        label={b.search}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
        }}
      />
      {q !== '' && rows.length > 0 && (
        <ul aria-label={b.results} className="m-0 flex list-none flex-col p-0">
          {rows.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-3 border-b border-subtle py-2"
            >
              <span className="flex flex-col">
                <b className="t-d-label">{p.name}</b>
                <span className="t-d-caption text-muted">
                  {[p.barcode ?? c.products.noBarcode, price(p)].join(' · ')}
                </span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                label={b.add1}
                aria-label={b.addFor(p.name)}
                onClick={() => {
                  onAdd(p);
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AddBarcodes({ onAdd }: { onAdd: (found: Product[]) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="flex flex-col gap-2">
      <TextArea
        label={b.barcodes}
        hint={b.barcodesHint}
        rows={3}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <div>
        <Button
          variant="secondary"
          size="sm"
          label={b.findBarcodes}
          loading={busy}
          onClick={() => {
            const codes = splitCodes(text);
            if (codes.length === 0) return;
            setBusy(true);
            setError(null);
            findByBarcodes(codes)
              .then((r) => {
                onAdd(r.found);
                setMissing(r.missing);
                setText(r.missing.join('\n'));
              })
              .catch((e: unknown) => {
                setError(e);
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        />
      </div>
      {missing.length > 0 && (
        <Feedback kind="alert" tone="warning" title={b.unknownBarcodes(missing.join(', '))} />
      )}
      {error !== null && <Feedback kind="alert" tone="error" title={describeError(error).body} />}
    </div>
  );
}

function AddDepartments({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <TextArea
      label={b.departments}
      hint={b.departmentsHint}
      rows={2}
      value={value.join('\n')}
      onChange={(e) => {
        onChange(e.target.value.split('\n'));
      }}
    />
  );
}

export function Builder({ categoryId }: { categoryId?: string }) {
  const navigate = useNavigate();
  const categories = useQuery(categoriesQuery());
  const existing = useQuery({
    ...categoryProductsQuery(categoryId ?? ''),
    enabled: categoryId !== undefined,
  });
  const category: Category | undefined =
    categoryId === undefined ? undefined : categories.data?.find((x) => x.id === categoryId);

  if (categories.isError || existing.isError)
    return (
      <ErrorScreen
        error={categories.error ?? existing.error}
        onRetry={() => {
          void categories.refetch();
          void existing.refetch();
        }}
        onHome={() => void navigate({ to: '/catalogue' })}
      />
    );
  if (categories.isPending || (categoryId !== undefined && existing.isPending))
    return <SkeletonTable label={c.loading} rows={5} />;
  if (categoryId !== undefined && category === undefined)
    return <State art="error" title={b.notFound.title} body={b.notFound.body} />;
  if (category !== undefined && category.kind !== 'custom')
    return <State art="off" title={b.notCustom.title} body={b.notCustom.body} />;
  return (
    <BuilderForm
      key={categoryId ?? 'new'}
      category={category}
      categories={categories.data}
      already={existing.data ?? []}
    />
  );
}

function BuilderForm({
  category,
  categories,
  already,
}: {
  category: Category | undefined;
  categories: Category[];
  already: Product[];
}) {
  const navigate = useNavigate();
  const editing = category !== undefined;
  const [name, setName] = useState(category?.name ?? '');
  const [chosen, setChosen] = useState<Chosen[]>(() =>
    already.map((product) => ({ product, from: 'already' })),
  );
  const [departments, setDepartments] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>('search');
  const [level, setLevel] = useState<CheckLevel | null>(category?.checkLevel ?? null);
  const [tried, setTried] = useState(false);
  const action = useCatalogueAction();

  const products = chosen.map((x) => x.product);
  const { floor, because } = checkFloor(
    products,
    categories,
    category?.checkLevelFloor ?? 'standard',
  );
  const effective: CheckLevel = floor === 'extra' ? 'extra' : (level ?? 'standard');
  const depts = departments.map((d) => d.trim()).filter((d) => d !== '');

  const server = fieldError(action.error);
  const nameError =
    tried && nameProblem(name)
      ? b.errors.name
      : server?.field === 'name'
        ? server.reason === 'already_exists'
          ? b.errors.nameTaken
          : b.errors.name
        : undefined;

  const add = (list: Product[], from: From) => {
    setChosen((current) => [
      ...current,
      ...list
        .filter((p) => !current.some((x) => x.product.id === p.id))
        .map((product) => ({ product, from })),
    ]);
  };

  const submit = () => {
    setTried(true);
    if (nameProblem(name)) return;
    const done = (saved: string) => {
      carryFlash(editing ? c.done.updated(saved) : c.done.created(saved));
      void navigate({ to: '/catalogue', search: { tab: 'custom' } });
    };
    if (category === undefined) {
      action.mutate(
        {
          kind: 'create',
          input: {
            name: name.trim(),
            checkLevel: effective,
            productIds: products.map((p) => p.id),
            ...(depts.length > 0 ? { posDepartments: depts } : {}),
          },
        },
        {
          onSuccess: () => {
            done(name.trim());
          },
        },
      );
      return;
    }
    const before = new Set(already.map((p) => p.id));
    const after = new Set(products.map((p) => p.id));
    action.mutate(
      {
        kind: 'update-category',
        categoryId: category.id,
        patch: {
          ...(name.trim() !== category.name ? { name: name.trim() } : {}),
          ...(effective !== category.checkLevel ? { checkLevel: effective } : {}),
          addProductIds: products.filter((p) => !before.has(p.id)).map((p) => p.id),
          removeProductIds: already.filter((p) => !after.has(p.id)).map((p) => p.id),
        },
      },
      {
        onSuccess: () => {
          done(name.trim());
        },
      },
    );
  };

  const nameOf = (id: string | null) => categories.find((x) => x.id === id)?.name ?? '';
  const columns: TableColumn<Chosen>[] = [
    {
      id: 'product',
      header: b.columns.product,
      cell: (x) => (
        <span className="flex flex-col">
          <b className="t-d-label">{x.product.name}</b>
          <span className="t-d-caption font-mono text-muted">
            {x.product.barcode ?? c.products.noBarcode}
          </span>
        </span>
      ),
    },
    { id: 'from', header: b.columns.from, cell: (x) => b.from[x.from] },
    { id: 'price', header: b.columns.price, align: 'right', cell: (x) => price(x.product) },
    {
      id: 'ready',
      header: b.columns.ready,
      cell: (x) => c.products.status[x.product.readiness],
    },
    {
      id: 'actions',
      header: b.columns.actions,
      align: 'right',
      cell: (x) => (
        <Button
          variant="tertiary"
          size="sm"
          label={b.remove}
          aria-label={b.removeFor(x.product.name)}
          onClick={() => {
            setChosen((current) => current.filter((y) => y.product.id !== x.product.id));
          }}
        />
      ),
    },
  ];

  const modes: { value: Mode; label: string }[] = [
    { value: 'search', label: b.modes.search },
    { value: 'barcode', label: b.modes.barcode },
    ...(editing ? [] : [{ value: 'department' as const, label: b.modes.department }]),
  ];
  const belowFloor = server?.field === 'checkLevel';

  return (
    <form
      noValidate
      className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="flex min-w-0 flex-col gap-4 rounded-lg border border-subtle bg-surface p-5">
        <TextField
          label={b.name}
          hint={b.nameHint}
          maxLength={NAME_MAX}
          value={name}
          {...(nameError === undefined ? {} : { error: nameError })}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <b className="t-d-label">{b.add}</b>
        <Segmented
          label={b.modesLabel}
          items={modes}
          value={mode}
          onValueChange={(v) => {
            setMode(v as Mode);
          }}
        />
        {mode === 'search' && (
          <SearchProducts
            exclude={new Set(products.map((p) => p.id))}
            onAdd={(p) => {
              add([p], 'search');
            }}
          />
        )}
        {mode === 'barcode' && (
          <AddBarcodes
            onAdd={(found) => {
              add(found, 'barcode');
            }}
          />
        )}
        {mode === 'department' && <AddDepartments value={departments} onChange={setDepartments} />}
        <Table
          caption={b.chosen}
          columns={columns}
          rows={chosen}
          rowKey={(x) => x.product.id}
          minWidth={640}
          empty={<span className="t-d-body text-secondary">{b.none}</span>}
        />
        {depts.length > 0 && (
          <span className="t-d-caption text-secondary">
            {b.departmentsChosen(depts.join(', '))}
          </span>
        )}
      </section>

      <aside className="flex flex-col gap-4">
        <section className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-5">
          <h2 className="t-d-h3 m-0">{b.levelTitle(c.levels[effective])}</h2>
          {floor === 'extra' && because.length > 0 ? (
            <>
              <span className="t-d-caption text-secondary">{b.levelAuto}</span>
              <ul className="t-d-body m-0 flex flex-col gap-1 pl-5">
                {because.map((p) => (
                  <li key={p.id}>
                    {p.extraChecks
                      ? b.levelWhyOwn(p.name)
                      : b.levelWhy(p.name, nameOf(p.categoryId))}
                  </li>
                ))}
              </ul>
              <span className="t-d-caption text-secondary">{b.levelNote}</span>
            </>
          ) : floor === 'extra' ? (
            <span className="t-d-caption text-secondary">{b.levelKept}</span>
          ) : (
            <span className="t-d-caption text-secondary">{b.levelFree}</span>
          )}
          {depts.length > 0 && (
            <span className="t-d-caption text-secondary">{b.levelDepartments}</span>
          )}
          <RadioGroup
            label={b.levelLabel}
            value={effective}
            onValueChange={(v) => {
              setLevel(v as CheckLevel);
            }}
            options={
              floor === 'extra'
                ? [
                    { value: 'extra', label: b.extraByRules },
                    { value: 'standard', label: b.standardNotAllowed, disabled: true },
                  ]
                : [
                    { value: 'standard', label: c.levels.standard },
                    { value: 'extra', label: c.levels.extra },
                  ]
            }
          />
          {belowFloor && <Feedback kind="alert" tone="error" title={b.errors.belowFloor} />}
        </section>
        <span className="t-d-caption text-secondary">{b.after}</span>
        {action.error !== null && server === null && (
          <Feedback kind="alert" tone="error" title={describeError(action.error).body} />
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            label={b.cancel}
            onClick={() => void navigate({ to: '/catalogue', search: { tab: 'custom' } })}
          />
          <Button type="submit" label={b.save} loading={action.isPending} />
        </div>
      </aside>
    </form>
  );
}

/** The breadcrumb's one link, back to the catalogue. */
const toCatalogue: RenderLink = ({ children, className }) => (
  <Link to="/catalogue" className={className}>
    {children}
  </Link>
);

export function BuilderPage({ categoryId }: { categoryId?: string }) {
  const categories = useQuery(categoriesQuery());
  const name = categories.data?.find((x) => x.id === categoryId)?.name;
  const title = categoryId === undefined ? b.newTitle : b.editTitle(name ?? '');
  return (
    <main className="flex flex-col gap-4 px-6 py-5 xl:gap-6 xl:px-10 xl:py-7">
      <Breadcrumbs
        items={[{ label: b.crumb, href: '/catalogue' }, { label: title }]}
        renderLink={toCatalogue}
      />
      <h1 className="t-d-h1 m-0">{title}</h1>
      <Builder {...(categoryId === undefined ? {} : { categoryId })} />
    </main>
  );
}
