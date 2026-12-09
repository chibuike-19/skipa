// The branch's product list on the phone (brief §10, SH-10, SH-11): fetched at check-in with
// `sinceVersion` (304 when unchanged), kept in IndexedDB, and read into memory for scanning, so a
// lookup is a Map read and scanning carries on with data off. If the API can't be reached, the
// copy already on the phone is used; with no copy at all, scanning can't start (SCAN-005).
import { ApiError, errorFromResponse } from '@skipa/api-client';
import { ERRORS } from '@skipa/contracts/errors';

import { track } from '../../analytics.ts';
import { api } from '../../api.ts';
import { barcodeKey, lookupKeys, type BarcodeFormat } from '../../lib/barcode.ts';
import { shopDb, type StoredCatalogue, type StoredProduct } from './shop-db.ts';

export interface Catalogue {
  branchId: string;
  version: number;
  syncedAt: string;
  /** barcodeKey → product */
  products: ReadonlyMap<string, StoredProduct>;
  /** Also by ID, for the cart and the server's quote. */
  byId: ReadonlyMap<string, StoredProduct>;
  categories: ReadonlyMap<string, { name: string; active: boolean }>;
  /** True when this copy came from the phone because the API couldn't be reached. */
  offline: boolean;
}

function inMemory(
  meta: StoredCatalogue,
  products: readonly StoredProduct[],
  offline: boolean,
): Catalogue {
  return {
    branchId: meta.branchId,
    version: meta.version,
    syncedAt: meta.syncedAt,
    products: new Map(products.map((p) => [p.key, p])),
    byId: new Map(products.map((p) => [p.id, p])),
    categories: new Map(meta.categories.map((c) => [c.id, { name: c.name, active: c.active }])),
    offline,
  };
}

async function stored(branchId: string): Promise<Catalogue | null> {
  const db = shopDb();
  const meta = await db.catalogues.get(branchId);
  if (meta === undefined) return null;
  const products = await db.products.where('branchId').equals(branchId).toArray();
  return inMemory(meta, products, true);
}

/** Branches whose catalogue load was reported this page load (web_app_loaded, once each). */
const reported = new Set<string>();

/**
 * Network first, then the phone's copy. Resolves with the catalogue to scan against; rejects only
 * when there is none anywhere. The first load per branch sends web_app_loaded (AD §9.1: "catalogue
 * cached after check-in"): how long it took and whether the phone's copy was still current.
 */
export async function loadCatalogue(branchId: string): Promise<Catalogue> {
  const started = performance.now();
  const before = await shopDb().catalogues.get(branchId);
  const cat = await fetchCatalogue(branchId);
  if (!reported.has(branchId)) {
    reported.add(branchId);
    track('web_app_loaded', {
      load_ms: Math.round(performance.now() - started),
      cached: cat.offline || before?.version === cat.version,
    });
  }
  return cat;
}

async function fetchCatalogue(branchId: string): Promise<Catalogue> {
  const db = shopDb();
  const meta = await db.catalogues.get(branchId);
  let result;
  try {
    result = await api.GET('/v1/branches/{branchId}/catalogue', {
      params: {
        path: { branchId },
        query: meta === undefined ? {} : { sinceVersion: meta.version },
      },
    });
  } catch (cause) {
    const local = await stored(branchId);
    if (local !== null) return local;
    throw cause instanceof ApiError ? cause : new ApiError(catalogueFailed(cause));
  }
  const now = new Date().toISOString();
  if (result.response.status === 304 && meta !== undefined) {
    const fresh = { ...meta, syncedAt: now };
    await db.catalogues.put(fresh);
    const products = await db.products.where('branchId').equals(branchId).toArray();
    return inMemory(fresh, products, false);
  }
  if (!result.response.ok || result.data === undefined) {
    const local = await stored(branchId);
    if (local !== null) return local;
    throw errorFromResponse(result.response, result.error);
  }
  const cat = result.data;
  const products: StoredProduct[] = cat.products.map((p) => ({
    branchId,
    key: barcodeKey(p.barcode),
    id: p.id,
    barcode: p.barcode,
    name: p.name,
    priceKobo: p.priceKobo,
    categoryId: p.categoryId,
    status: p.status,
  }));
  const fresh: StoredCatalogue = {
    branchId,
    version: cat.version,
    generatedAt: cat.generatedAt,
    syncedAt: now,
    categories: cat.categories,
  };
  await db.transaction('rw', db.products, db.catalogues, async () => {
    await db.products.where('branchId').equals(branchId).delete();
    await db.products.bulkPut(products);
    await db.catalogues.put(fresh);
  });
  return inMemory(fresh, products, false);
}

/** No answer and nothing on the phone: SCAN-005, "We couldn't load the products". */
function catalogueFailed(cause: unknown): ConstructorParameters<typeof ApiError>[0] {
  return {
    kind: 'network',
    status: null,
    code: 'SCAN-005',
    rawCode: 'SCAN-005',
    message: cause instanceof Error ? cause.message : 'catalogue unavailable',
    userMessage: ERRORS['SCAN-005'].userMessage,
    requestId: null,
    cause,
  };
}

/** What a scan found (SH-10, SH-12, SH-13). */
export type ScanResult =
  | { kind: 'add'; product: StoredProduct }
  | {
      kind: 'not-included';
      product: StoredProduct;
      reason: 'till_only' | 'category_off' | 'not_ready';
    }
  | { kind: 'price-updating'; product: StoredProduct }
  | { kind: 'not-found'; barcode: string };

export function findProduct(cat: Catalogue, raw: string, format?: BarcodeFormat): ScanResult {
  let product: StoredProduct | undefined;
  for (const key of lookupKeys(raw, format)) {
    product = cat.products.get(key);
    if (product !== undefined) break;
  }
  if (product === undefined) return { kind: 'not-found', barcode: raw.replace(/\D/g, '') };
  // A category switched off since the product list was built counts as off, whatever the row says.
  const category = cat.categories.get(product.categoryId);
  if (category?.active === false && product.status === 'available')
    return { kind: 'not-included', product, reason: 'category_off' };
  switch (product.status) {
    case 'available':
      return { kind: 'add', product };
    case 'price_updating':
      return { kind: 'price-updating', product };
    case 'till_only':
    case 'category_off':
    case 'not_ready':
      return { kind: 'not-included', product, reason: product.status };
  }
}
