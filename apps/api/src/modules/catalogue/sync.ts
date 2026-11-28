// The POS catalogue sync plan (AD §6.7 "Catalogue sync"; PO-01, PO-02, PO-10, CT-05). Pure: it
// compares what the POS sent with what is stored and says what to write. The service runs the plan
// in one transaction.
//
// - Products are matched by pos_product_id. The POS owns name, barcode, department, variable price
//   and sold-by-weight; the store owns weight, extra checks, till-only and category (CT-04).
// - New products go to the category their department is mapped to; unmapped ones have no category,
//   so they stay off the shopper catalogue until head office places them.
// - Inactive products are kept, marked deleted in the POS; till-only products still sync (PO-10).
// - Each price the POS confirms is fresh again (12.4); a changed or new price is appended to
//   product_price_history (append-only).
import { posProductProblem, type PosProduct } from '@skipa/domain/pos';

import type { SyncedPrice, SyncedProduct } from './repo.ts';

export interface SyncInput {
  row: number | null;
  product: PosProduct;
}

export interface SyncError {
  row: number | null;
  posProductId: string | null;
  error: string;
}

export interface SyncState {
  products: readonly SyncedProduct[];
  prices: readonly SyncedPrice[];
  /** pos_department → category. */
  mappings: ReadonlyMap<string, string>;
  /** branch code → branch id. */
  branches: ReadonlyMap<string, string>;
}

export interface SyncOptions {
  /** Files check GS1 check digits; API connectors only the stored format. */
  strictBarcode: boolean;
  /** Branches the sender may change (a manager's upload); undefined = every branch. */
  allowedBranchIds?: ReadonlySet<string> | undefined;
  newId: () => string;
}

export interface SyncPlan {
  products: SyncedProduct[];
  prices: SyncedPrice[];
  history: { branchId: string; productId: string; priceKobo: number }[];
  errors: SyncError[];
  seen: number;
  changed: number;
  branchIds: string[];
}

function sameProduct(a: SyncedProduct, b: SyncedProduct): boolean {
  return (
    a.barcode === b.barcode &&
    a.name === b.name &&
    a.posDepartment === b.posDepartment &&
    a.categoryId === b.categoryId &&
    a.variablePrice === b.variablePrice &&
    a.soldByWeight === b.soldByWeight &&
    a.deletedInPos === b.deletedInPos
  );
}

export function planSync(
  state: SyncState,
  items: Iterable<SyncInput>,
  options: SyncOptions,
): SyncPlan {
  const byPosId = new Map(state.products.map((p) => [p.posProductId, p]));
  const priceOf = new Map(state.prices.map((p) => [`${p.branchId}|${p.productId}`, p]));
  // Barcodes in use by live products, as the batch leaves them.
  const barcodeOwner = new Map<string, string>();
  for (const p of state.products)
    if (p.barcode !== null && !p.deletedInPos) barcodeOwner.set(p.barcode, p.posProductId);

  const next = new Map<string, SyncedProduct>(); // posProductId → product as the POS sent it
  const prices = new Map<string, SyncedPrice>();
  const errors: SyncError[] = [];
  const changedIds = new Set<string>();
  const branchIds = new Set<string>();
  const rowsSeen = new Set<string>(); // branchId|posProductId
  let seen = 0;

  for (const { row, product: p } of items) {
    seen++;
    const fail = (error: string) => {
      errors.push({ row, posProductId: p.posProductId === '' ? null : p.posProductId, error });
    };
    const problem = posProductProblem(p, { strictBarcode: options.strictBarcode });
    if (problem !== null) {
      fail(problem);
      continue;
    }
    const branchId = state.branches.get(p.branchCode);
    if (branchId === undefined) {
      fail(`no branch with code ${p.branchCode}`);
      continue;
    }
    if (options.allowedBranchIds && !options.allowedBranchIds.has(branchId)) {
      fail(`branch ${p.branchCode} is not one of yours`);
      continue;
    }
    const key = `${branchId}|${p.posProductId}`;
    if (rowsSeen.has(key)) {
      fail(`pos_product_id ${p.posProductId} appears twice for branch ${p.branchCode}`);
      continue;
    }

    // Product-level fields: the first row for a product decides them.
    let product = next.get(p.posProductId);
    if (product === undefined) {
      const existing = byPosId.get(p.posProductId);
      const deletedInPos = !p.active;
      if (p.barcode !== null && !deletedInPos) {
        const owner = barcodeOwner.get(p.barcode);
        if (owner !== undefined && owner !== p.posProductId) {
          fail(`barcode ${p.barcode} already belongs to product ${owner}`);
          continue;
        }
      }
      const mapped = p.department === null ? undefined : state.mappings.get(p.department);
      product = {
        id: existing?.id ?? options.newId(),
        posProductId: p.posProductId,
        barcode: p.barcode,
        name: p.name.trim(),
        posDepartment: p.department,
        // The store's placement wins; the mapping only places products without a category.
        categoryId: existing?.categoryId ?? mapped ?? null,
        variablePrice: p.variablePrice,
        soldByWeight: p.soldByWeight,
        deletedInPos,
      };
      if (
        existing?.barcode !== undefined &&
        existing.barcode !== null &&
        existing.barcode !== product.barcode
      )
        barcodeOwner.delete(existing.barcode);
      if (product.barcode !== null && !deletedInPos)
        barcodeOwner.set(product.barcode, p.posProductId);
      next.set(p.posProductId, product);
      if (!existing || !sameProduct(existing, product)) changedIds.add(product.id);
    }

    rowsSeen.add(key);
    branchIds.add(branchId);
    // Variable-price items may come with no price; they keep no branch price (never sellable).
    if (p.priceKobo === 0) continue;
    const price: SyncedPrice = {
      branchId,
      productId: product.id,
      priceKobo: p.priceKobo,
      stockQty: p.stockQty,
    };
    prices.set(key, price);
    const before = priceOf.get(`${branchId}|${product.id}`);
    if (!before || before.priceKobo !== price.priceKobo || before.stockQty !== price.stockQty)
      changedIds.add(product.id);
  }

  const history = [...prices.values()]
    .filter((p) => priceOf.get(`${p.branchId}|${p.productId}`)?.priceKobo !== p.priceKobo)
    .map(({ branchId, productId, priceKobo }) => ({ branchId, productId, priceKobo }));
  const changedProducts = [...next.values()].filter((p) => {
    const existing = byPosId.get(p.posProductId);
    return !existing || !sameProduct(existing, p);
  });
  return {
    products: changedProducts,
    prices: [...prices.values()],
    history,
    errors,
    seen,
    changed: changedIds.size,
    branchIds: [...branchIds],
  };
}
