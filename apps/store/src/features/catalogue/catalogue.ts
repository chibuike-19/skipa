// The catalogue (SD-Catalogue, CT-01–09): categories with their per-branch switches and readiness,
// products with what stops each one being sold through Skipa, custom categories, weights and the
// pilot loss baseline. Prices, stock, names and barcodes always come from the POS (PO-01).
import { ApiError, unwrap, type Schema } from '@skipa/api-client';
import {
  allowedCheckLevel,
  checkLevelFloor,
  needsExtraChecks,
  type CheckLevel,
} from '@skipa/domain/catalogue';
import { watDate } from '@skipa/domain/time';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../../api.ts';

export type Category = Schema<'Category'>;
export type Product = Schema<'Product'>;
export type Readiness = Product['readiness'];
export type { CheckLevel };

const KEY = ['store', 'catalogue'] as const;

export const categoriesQuery = () =>
  queryOptions({
    queryKey: [...KEY, 'categories'],
    queryFn: () => unwrap(api.GET('/v1/store/categories')),
    staleTime: 0,
  });

export interface ProductFilter {
  categoryId?: string;
  /** One readiness, or not_ready for everything the product itself lacks (gap 30). */
  readiness?: Readiness | 'not_ready';
  q?: string;
}

/** A weights import, read until its result is in (gap 32): every 0.7 s while it's processing. */
export const posFileQuery = (posFileId: string) =>
  queryOptions({
    queryKey: [...KEY, 'pos-file', posFileId],
    queryFn: () =>
      unwrap(api.GET('/v1/store/pos-files/{posFileId}', { params: { path: { posFileId } } })),
    refetchInterval: (query) =>
      query.state.data === undefined || query.state.data.result === null ? 700 : false,
  });

export const productsQuery = (filter: ProductFilter) =>
  infiniteQueryOptions({
    queryKey: [...KEY, 'products', filter],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/products', {
          params: {
            query: {
              ...filter,
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });

/** Every product in a category (a custom category is small; read until the last page). */
export const categoryProductsQuery = (categoryId: string) =>
  queryOptions({
    queryKey: [...KEY, 'category-products', categoryId],
    queryFn: async () => {
      const all: Product[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 20; page++) {
        const res: Schema<'PageProduct'> = await unwrap(
          api.GET('/v1/store/products', {
            params: { query: { categoryId, ...(cursor === null ? {} : { cursor }) } },
          }),
        );
        all.push(...res.data);
        cursor = res.nextCursor;
        if (cursor === null) break;
      }
      return all;
    },
    staleTime: 0,
  });

/** Readiness values the products list filters by, in the order the chips show them. */
export const READINESS: readonly Readiness[] = [
  'missing_weight',
  'missing_barcode',
  'variable_price',
  'sold_by_weight',
  'till_only',
  'category_off',
  'price_stale',
  'ready',
];

/** Products in a category that shoppers can't buy until the store or the POS fixes them. */
export const toFix = (c: Category): number =>
  (c.readiness?.missingWeight ?? 0) + (c.readiness?.missingBarcode ?? 0);

/** The API's limits (catalogue/service.ts). */
export const NAME_MIN = 2;
export const NAME_MAX = 60;
export const MAX_WEIGHT_GRAMS = 100_000;
export const REASON_MIN = 3;

export const nameProblem = (name: string): boolean => {
  const n = name.trim().length;
  return n < NAME_MIN || n > NAME_MAX;
};

/** "410" → 410; anything that isn't a whole number of grams from 1 to 100,000 → null. */
export function parseGrams(text: string): number | null {
  const t = text.trim().replace(/\s*g$/i, '').replaceAll(',', '');
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_WEIGHT_GRAMS ? n : null;
}

/**
 * CT-03, as the API decides it: the products that make a custom category need extra checks (marked
 * extra checks themselves, or coming from a standard category whose level is extra), and the floor
 * that follows. The API checks again when it saves.
 */
export function checkFloor(
  products: readonly Product[],
  categories: readonly Category[],
  currentFloor: CheckLevel = 'standard',
): { floor: CheckLevel; because: Product[] } {
  const because = products.filter((p) => {
    const from = categories.find((c) => c.id === p.categoryId);
    return needsExtraChecks({
      extraChecks: p.extraChecks,
      from:
        from === undefined
          ? null
          : { kind: from.kind, level: from.checkLevel, floor: from.checkLevelFloor },
    });
  });
  const floor = checkLevelFloor({
    currentFloor,
    products: because.map(() => ({ needsExtraChecks: true })),
  });
  return { floor, because };
}

export { allowedCheckLevel };

/** A field the API named in a SYS-400 (details.field), and why. */
export function fieldError(error: unknown): { field: string; reason: string } | null {
  if (!(error instanceof ApiError) || error.code !== 'SYS-400') return null;
  const field = error.detail('field');
  const reason = error.detail('reason');
  return field === null ? null : { field, reason: reason ?? '' };
}

export type CatalogueAction =
  | {
      kind: 'switch';
      branchId: string;
      categoryId: string;
      active: boolean;
      reason: string;
      /** Pilot stores: the 3 months before go-live, recorded before switching on (CT-08). */
      baseline?: Omit<Schema<'Baseline'>, 'branchId' | 'categoryId'>;
    }
  | { kind: 'create'; input: Schema<'CategoryCreate'> }
  | { kind: 'update-category'; categoryId: string; patch: Schema<'CategoryPatch'> }
  | { kind: 'update-product'; productId: string; patch: Schema<'ProductPatch'> }
  | { kind: 'import-weights'; file: File };

type ActionResult = Category | Product | Schema<'PosFile'> | null;

export function useCatalogueAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: CatalogueAction): Promise<ActionResult> => {
      switch (action.kind) {
        case 'switch': {
          // The baseline first: if it is refused, nothing has been switched on.
          if (action.baseline !== undefined)
            await unwrap(
              api.POST('/v1/store/baselines', {
                body: {
                  ...action.baseline,
                  branchId: action.branchId,
                  categoryId: action.categoryId,
                },
              }),
            );
          return unwrap(
            api.PUT('/v1/store/branches/{branchId}/categories/{categoryId}', {
              params: { path: { branchId: action.branchId, categoryId: action.categoryId } },
              body: { active: action.active, reason: action.reason },
            }),
          );
        }
        case 'create':
          return unwrap(api.POST('/v1/store/categories', { body: action.input }));
        case 'update-category':
          return unwrap(
            api.PATCH('/v1/store/categories/{categoryId}', {
              params: { path: { categoryId: action.categoryId } },
              body: action.patch,
            }),
          );
        case 'update-product':
          return unwrap(
            api.PATCH('/v1/store/products/{productId}', {
              params: { path: { productId: action.productId } },
              body: action.patch,
            }),
          );
        case 'import-weights': {
          const form = new FormData();
          form.set('file', action.file);
          form.set('kind', 'weights');
          return unwrap(
            api.POST('/v1/store/products/weights-import', {
              body: { file: action.file.name },
              bodySerializer: () => form,
            }),
          );
        }
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

/**
 * CT-08: the pilot baseline covers the 3 whole months before this one (WAT), e.g. 1 Aug–31 Oct
 * when switching on in November.
 */
export function baselinePeriod(now: Date): { periodStart: string; periodEnd: string } {
  const [y = 0, m = 1] = watDate(now).split('-').map(Number);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return {
    periodStart: iso(new Date(Date.UTC(y, m - 4, 1))),
    periodEnd: iso(new Date(Date.UTC(y, m - 1, 0))),
  };
}

const dayMonth = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "2026-08-01", "2026-10-31" → "1 Aug 2026 to 31 Oct 2026" (calendar dates, no time zone). */
export const periodLabel = (start: string, end: string): string =>
  `${dayMonth.format(new Date(`${start}T00:00:00Z`))} to ${dayMonth.format(new Date(`${end}T00:00:00Z`))}`;

/** "6150000100019, 4015400672123" or one per line → the codes, without repeats. */
export const splitCodes = (text: string): string[] => [
  ...new Set(
    text
      .split(/[\s,]+/)
      .map((x) => x.trim())
      .filter((x) => x !== ''),
  ),
];

/** Products with exactly these barcodes (the API's search matches a barcode by its start). */
export async function findByBarcodes(
  codes: readonly string[],
): Promise<{ found: Product[]; missing: string[] }> {
  const found: Product[] = [];
  const missing: string[] = [];
  for (const code of codes) {
    const page = await unwrap(api.GET('/v1/store/products', { params: { query: { q: code } } }));
    const hit = page.data.find((p) => p.barcode === code);
    if (hit === undefined) missing.push(code);
    else found.push(hit);
  }
  return { found, missing };
}
