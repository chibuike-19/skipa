// The store dashboard's catalogue (SD-Catalogue, CT-01–09), mirroring apps/api catalogue/service.ts:
// categories with per-branch switches and readiness counts, products with readiness for the
// signed-in person's branches, custom categories whose check level can't go below what their
// products need (CT-03), till-only and extra-checks products, weights, and pilot loss baselines.
//
// It starts from the shopper catalogue (seed.ts CATALOGUE_PRODUCTS), each product set up so the
// dashboard explains the status the phone shows, plus products the phone never sees (no barcode,
// variable price, sold by weight) and a custom category. Changes here do not reach the shopper
// app's mocked catalogue, which stays fixed.
import {
  allowedCheckLevel,
  checkLevelFloor,
  isPriceStale,
  isValidBarcode,
  needsExtraChecks,
  readiness,
  type CheckLevel,
  type Readiness,
} from '@skipa/domain/catalogue';

import { BRANCHES, CATALOGUE_PRODUCTS, gs1CheckDigit, ORG } from './seed.ts';

const LK = BRANCHES[0]?.branch.branchId ?? '';
const IK = BRANCHES[1]?.branch.branchId ?? '';
const VI = BRANCHES[2]?.branch.branchId ?? '';

const PAGE = 50;
const MAX_WEIGHT_GRAMS = 100_000;
/** Branch setting stale_price_hours (12.4): the seed's branches keep the default. */
const STALE_HOURS = 24;

export interface MockCategory {
  id: string;
  organisationId: string;
  name: string;
  kind: 'standard' | 'custom';
  checkLevel: CheckLevel;
  checkLevelFloor: CheckLevel;
  /** Branch ID → switched on, and when it last was. Branches never switched have no entry. */
  branches: Map<string, { active: boolean; activatedAt: string | null }>;
}

export interface MockProduct {
  id: string;
  organisationId: string;
  name: string;
  barcode: string | null;
  categoryId: string | null;
  posDepartment: string | null;
  weightGrams: number | null;
  soldByWeight: boolean;
  variablePrice: boolean;
  extraChecks: boolean;
  soldThroughSkipa: boolean;
  prices: { branchId: string; priceKobo: number; priceSyncedAt: string; stockQty: number | null }[];
}

export interface Baseline {
  branchId: string;
  categoryId: string;
  periodStart: string;
  periodEnd: string;
  salesKobo: number;
  lossKobo: number;
  agreedMarginBps: number;
  recordedBy: string;
}

/** What the API answers instead of a result (SYS-400 carries the field and reason in details). */
export type CatalogueFailure =
  | { code: 'SYS-400'; field: string; reason: string; floor?: CheckLevel }
  | { code: 'SYS-404' | 'SYS-409' | 'AUTH-005' };

/** The signed-in person as the catalogue sees them. */
export interface CatalogueActor {
  id: string;
  role: string;
  organisationId: string;
  branchIds: readonly string[];
}

// ---------- seed ----------

const cat = (n: number) => `0193a1f2-2222-7000-8000-${String(n).padStart(12, '0')}`;
const prod = (n: number) => `0193a1f2-3333-7000-8000-${String(n).padStart(12, '0')}`;
const ean = (body: string) => body + gs1CheckDigit(body);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

const CAT = {
  drinks: cat(1),
  alcohol: cat(2),
  food: cat(3),
  household: cat(4),
  baby: cat(5),
  snacks: cat(6),
  electronics: cat(7),
  party: cat(8),
  harbourDrinks: cat(101),
} as const;

const DEPARTMENT: Record<string, string> = {
  [CAT.drinks]: 'Drinks (14)',
  [CAT.alcohol]: 'Wines and spirits (15)',
  [CAT.food]: 'Grocery (9)',
  [CAT.household]: 'Household (21)',
  [CAT.baby]: 'Baby (30)',
  [CAT.snacks]: 'Snacks (10)',
  [CAT.electronics]: 'Electronics (40)',
  [CAT.party]: 'Party (44)',
};

/** Pack weights (grams) of the shopper catalogue's products, by product number. */
const WEIGHTS: Record<number, number> = {
  1: 360,
  2: 650,
  3: 950,
  10: 5_050,
  11: 25_200,
  12: 420,
  13: 940,
  14: 75,
  15: 180,
  16: 360,
  17: 980,
  18: 1_250,
  19: 790,
  20: 140,
  21: 430,
  22: 510,
  23: 920,
  24: 380,
  25: 80,
  26: 110,
  27: 55,
  28: 30,
};

function seedCategories(): MockCategory[] {
  const on = (at: string) => ({ active: true, activatedAt: at });
  const off = { active: false, activatedAt: null };
  const since = '2026-09-01T08:00:00.000Z';
  const c = (
    id: string,
    name: string,
    level: CheckLevel,
    branches: [string, { active: boolean; activatedAt: string | null }][],
    kind: 'standard' | 'custom' = 'standard',
    organisationId: string = ORG.adunni,
  ): MockCategory => ({
    id,
    organisationId,
    name,
    kind,
    checkLevel: level,
    checkLevelFloor: level,
    branches: new Map(branches),
  });
  return [
    c(CAT.drinks, 'Drinks', 'standard', [
      [LK, on(since)],
      [IK, on(since)],
    ]),
    c(CAT.alcohol, 'Alcoholic drinks', 'extra', [
      [LK, off],
      [IK, on('2026-10-06T09:00:00.000Z')],
    ]),
    c(CAT.food, 'Packaged food', 'standard', [
      [LK, on(since)],
      [IK, on(since)],
    ]),
    c(CAT.household, 'Household', 'standard', [
      [LK, on(since)],
      [IK, on(since)],
    ]),
    c(CAT.baby, 'Baby', 'extra', [
      [LK, on(since)],
      [IK, on(since)],
    ]),
    c(CAT.snacks, 'Snacks', 'standard', [
      [LK, on(since)],
      [IK, on(since)],
    ]),
    c(CAT.electronics, 'Electronics', 'extra', []),
    c(
      CAT.party,
      'Weekend party pack',
      'standard',
      [[LK, on('2026-11-14T10:00:00.000Z')]],
      'custom',
    ),
    c(CAT.harbourDrinks, 'Drinks', 'standard', [[VI, on(since)]], 'standard', ORG.harbour),
  ];
}

function seedProducts(): MockProduct[] {
  const priced = (priceKobo: number, opts: { stale?: boolean; outOfStockAt?: string } = {}) =>
    [LK, IK].map((branchId) => ({
      branchId,
      priceKobo,
      priceSyncedAt: hoursAgo(opts.stale === true ? 30 : 2),
      stockQty: opts.outOfStockAt === branchId ? 0 : 24,
    }));
  const fromShopper = CATALOGUE_PRODUCTS.map((p): MockProduct => {
    const n = Number(p.id.slice(-12));
    return {
      id: p.id,
      organisationId: ORG.adunni,
      name: p.name,
      barcode: p.barcode,
      categoryId: p.categoryId,
      posDepartment: DEPARTMENT[p.categoryId] ?? null,
      // "Not ready" on the phone: the store hasn't given it a weight yet.
      weightGrams: p.status === 'not_ready' ? null : (WEIGHTS[n] ?? 500),
      soldByWeight: false,
      variablePrice: false,
      extraChecks: false,
      soldThroughSkipa: p.status !== 'till_only',
      prices: priced(p.priceKobo, {
        stale: p.status === 'price_updating',
        // Tomato paste has sold out at Lekki (readiness counts it as out of stock).
        ...(n === 21 ? { outOfStockAt: LK } : {}),
      }),
    };
  });
  const extra = (
    n: number,
    name: string,
    categoryId: string,
    naira: number,
    fields: Partial<MockProduct> = {},
  ): MockProduct => ({
    id: prod(n),
    organisationId: ORG.adunni,
    name,
    barcode: ean(`61500002${String(n).padStart(4, '0')}`),
    categoryId,
    posDepartment: DEPARTMENT[categoryId] ?? null,
    weightGrams: 500,
    soldByWeight: false,
    variablePrice: false,
    extraChecks: false,
    soldThroughSkipa: true,
    prices: priced(naira * 100),
    ...fields,
  });
  return [
    ...fromShopper,
    extra(40, 'Palm oil 1 L', CAT.food, 2_600, { barcode: null }),
    extra(41, 'Smoked fish (per piece)', CAT.food, 1_800, { variablePrice: true }),
    extra(42, 'Tomatoes (per kg)', CAT.food, 1_500, { soldByWeight: true, weightGrams: null }),
    extra(43, 'Rice, local 10 kg', CAT.food, 21_500, { weightGrams: null }),
    extra(44, 'Spaghetti 1 kg', CAT.food, 1_900, { weightGrams: null }),
    extra(45, 'Phone charger 20 W', CAT.electronics, 9_800, { weightGrams: null }),
    extra(46, 'Bluetooth speaker', CAT.electronics, 32_000, { weightGrams: 620 }),
    extra(47, 'Party cups, 50 pack', CAT.party, 2_200, { weightGrams: null }),
    extra(48, 'Paper plates, 25 pack', CAT.party, 1_600, { weightGrams: 300 }),
    extra(49, 'Cooking gas regulator', CAT.household, 18_500, { weightGrams: 620 }),
    {
      ...extra(60, 'Malt drink 33 cl', CAT.harbourDrinks, 450),
      organisationId: ORG.harbour,
      barcode: '6156000231187',
      prices: [{ branchId: VI, priceKobo: 45_000, priceSyncedAt: hoursAgo(1), stockQty: 12 }],
    },
  ];
}

// ---------- state ----------

/** A weights import (CT-07) and its outcome: rows applied, rows refused, the first 20 bad rows. */
export interface WeightFile {
  id: string;
  organisationId: string;
  rowCount: number;
  createdAt: string;
  applied: number;
  rejected: number;
  errors: string[];
}

/** How long the mock's import "job" takes before its result can be read. */
export const WEIGHTS_JOB_MS = 500;

/** readiness= values that mean what the product itself lacks (the scanner's "not ready"). */
const NOT_READY = ['missing_barcode', 'missing_weight', 'sold_by_weight', 'variable_price'];

const state = {
  categories: new Map<string, MockCategory>(),
  products: new Map<string, MockProduct>(),
  baselines: [] as Baseline[],
  weightFiles: new Map<string, WeightFile>(),
};

export function resetCatalogue(): void {
  state.categories = new Map(seedCategories().map((c) => [c.id, c]));
  state.products = new Map(seedProducts().map((p) => [p.id, p]));
  state.baselines = [];
  state.weightFiles.clear();
}
resetCatalogue();

/** Head office sees every branch of the organisation; others their assigned branches. */
function branchesOf(actor: CatalogueActor): string[] {
  const all = BRANCHES.filter((b) => b.branch.organisationId === actor.organisationId).map(
    (b) => b.branch.branchId,
  );
  return actor.role === 'head_office_admin' ? all : all.filter((b) => actor.branchIds.includes(b));
}

const inOrg = (actor: CatalogueActor) => (x: { organisationId: string }) =>
  x.organisationId === actor.organisationId;

/** Whether a product needs extra checks wherever it goes (service.ts carries). */
function carries(p: MockProduct): boolean {
  const from = p.categoryId === null ? undefined : state.categories.get(p.categoryId);
  return needsExtraChecks({
    extraChecks: p.extraChecks,
    from:
      from === undefined
        ? null
        : { kind: from.kind, level: from.checkLevel, floor: from.checkLevelFloor },
  });
}

function categoryOut(c: MockCategory, branchIds: readonly string[]) {
  const counts = {
    ready: 0,
    missingWeight: 0,
    missingBarcode: 0,
    outOfStock: 0,
    tillOnly: 0,
    variablePrice: 0,
    soldByWeight: 0,
    total: 0,
  };
  for (const p of state.products.values()) {
    if (p.categoryId !== c.id) continue;
    // Product-level readiness; branch switches and prices show per branch. The buckets (all but
    // out of stock, which overlaps them) add up to the total (gap 29).
    const r = readiness({ ...p, categoryActive: true, priceStale: false });
    counts.total++;
    if (r === 'ready') counts.ready++;
    else if (r === 'missing_weight') counts.missingWeight++;
    else if (r === 'missing_barcode') counts.missingBarcode++;
    else if (r === 'till_only') counts.tillOnly++;
    else if (r === 'variable_price') counts.variablePrice++;
    else if (r === 'sold_by_weight') counts.soldByWeight++;
    if (p.prices.some((x) => branchIds.includes(x.branchId) && x.stockQty === 0))
      counts.outOfStock++;
  }
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    checkLevel: c.checkLevel,
    checkLevelFloor: c.checkLevelFloor,
    branches: branchIds.map((branchId) => {
      const t = c.branches.get(branchId);
      return {
        branchId,
        active: t?.active ?? false,
        activatedAt: t?.activatedAt ?? null,
        // Whether a loss baseline is already recorded here (gap 31, CT-08).
        hasBaseline: state.baselines.some((b) => b.branchId === branchId && b.categoryId === c.id),
      };
    }),
    readiness: counts,
  };
}

function productOut(p: MockProduct, branchIds: readonly string[]) {
  const now = new Date();
  const own = p.prices.filter((x) => branchIds.includes(x.branchId));
  const category = p.categoryId === null ? undefined : state.categories.get(p.categoryId);
  // On at any of the actor's branches; stale only if stale everywhere it is priced.
  const categoryActive = branchIds.some((b) => category?.branches.get(b)?.active === true);
  const priceStale =
    own.length > 0 && own.every((x) => isPriceStale(new Date(x.priceSyncedAt), STALE_HOURS, now));
  const r: Readiness = readiness({ ...p, categoryActive, priceStale });
  return {
    id: p.id,
    name: p.name,
    barcode: p.barcode,
    categoryId: p.categoryId,
    posDepartment: p.posDepartment,
    weightGrams: p.weightGrams,
    extraChecks: p.extraChecks,
    soldThroughSkipa: p.soldThroughSkipa,
    readiness: r,
    branchPrices: own.map((x) => ({ ...x })),
  };
}

const nameLength = (name: string) => name.length >= 2 && name.length <= 60;
const nameTaken = (actor: CatalogueActor, name: string, except?: string) =>
  [...state.categories.values()].some(
    (c) => inOrg(actor)(c) && c.id !== except && c.name.toLowerCase() === name.toLowerCase(),
  );

export const storeCatalogue = {
  categories(actor: CatalogueActor) {
    const branchIds = branchesOf(actor);
    return [...state.categories.values()]
      .filter(inOrg(actor))
      .map((c) => categoryOut(c, branchIds));
  },

  createCategory(
    actor: CatalogueActor,
    input: {
      name: string;
      checkLevel?: CheckLevel;
      productIds?: string[];
      barcodes?: string[];
      posDepartments?: string[];
    },
  ): ReturnType<typeof categoryOut> | CatalogueFailure {
    const name = input.name.trim();
    if (!nameLength(name)) return { code: 'SYS-400', field: 'name', reason: 'length' };
    if (nameTaken(actor, name)) return { code: 'SYS-400', field: 'name', reason: 'already_exists' };
    const moving = [...state.products.values()].filter(
      (p) =>
        inOrg(actor)(p) &&
        ((input.productIds ?? []).includes(p.id) ||
          (p.barcode !== null && (input.barcodes ?? []).includes(p.barcode)) ||
          (p.posDepartment !== null && (input.posDepartments ?? []).includes(p.posDepartment))),
    );
    const floor = checkLevelFloor({
      currentFloor: 'standard',
      products: moving.map((p) => ({ needsExtraChecks: carries(p) })),
    });
    const level = input.checkLevel ?? floor;
    if (!allowedCheckLevel(level, floor))
      return { code: 'SYS-400', field: 'checkLevel', reason: 'below_floor', floor };
    const id = crypto.randomUUID();
    const carrying = new Set(moving.filter(carries).map((p) => p.id));
    for (const p of moving) {
      if (carrying.has(p.id)) p.extraChecks = true;
      p.categoryId = id;
    }
    const created: MockCategory = {
      id,
      organisationId: actor.organisationId,
      name,
      kind: 'custom',
      checkLevel: level,
      checkLevelFloor: floor,
      branches: new Map(),
    };
    state.categories.set(id, created);
    return categoryOut(created, branchesOf(actor));
  },

  updateCategory(
    actor: CatalogueActor,
    categoryId: string,
    patch: {
      name?: string;
      checkLevel?: CheckLevel;
      addProductIds?: string[];
      removeProductIds?: string[];
    },
  ): ReturnType<typeof categoryOut> | CatalogueFailure {
    const category = state.categories.get(categoryId);
    if (category === undefined || !inOrg(actor)(category)) return { code: 'SYS-404' };
    let name = category.name;
    if (patch.name !== undefined) {
      name = patch.name.trim();
      if (!nameLength(name)) return { code: 'SYS-400', field: 'name', reason: 'length' };
      if (nameTaken(actor, name, categoryId))
        return { code: 'SYS-400', field: 'name', reason: 'already_exists' };
    }
    const arriving = [...state.products.values()].filter(
      (p) =>
        inOrg(actor)(p) &&
        (patch.addProductIds ?? []).includes(p.id) &&
        p.categoryId !== categoryId,
    );
    const floor = checkLevelFloor({
      currentFloor: category.checkLevelFloor,
      products: arriving.map((p) => ({ needsExtraChecks: carries(p) })),
    });
    const level = patch.checkLevel ?? category.checkLevel;
    if (!allowedCheckLevel(level, floor))
      return { code: 'SYS-400', field: 'checkLevel', reason: 'below_floor', floor };
    const carrying = new Set(arriving.filter(carries).map((p) => p.id));
    for (const p of arriving) {
      if (carrying.has(p.id)) p.extraChecks = true;
      p.categoryId = categoryId;
    }
    // Removed products have no category until they are put in another (not sellable meanwhile).
    for (const p of state.products.values())
      if (p.categoryId === categoryId && (patch.removeProductIds ?? []).includes(p.id))
        p.categoryId = null;
    category.name = name;
    category.checkLevelFloor = floor;
    category.checkLevel = level;
    return categoryOut(category, branchesOf(actor));
  },

  /** CT-01: switch a category on or off at one branch. */
  toggle(
    actor: CatalogueActor,
    branchId: string,
    categoryId: string,
    input: { active: boolean; reason: string },
  ): ReturnType<typeof categoryOut> | CatalogueFailure {
    if (input.reason.trim().length < 3)
      return { code: 'SYS-400', field: 'reason', reason: 'required' };
    const branchIds = branchesOf(actor);
    if (!branchIds.includes(branchId)) return { code: 'AUTH-005' };
    const category = state.categories.get(categoryId);
    if (category === undefined || !inOrg(actor)(category)) return { code: 'SYS-404' };
    const was = category.branches.get(branchId);
    if ((was?.active ?? false) !== input.active)
      category.branches.set(branchId, {
        active: input.active,
        activatedAt: input.active ? new Date().toISOString() : (was?.activatedAt ?? null),
      });
    return categoryOut(category, branchIds);
  },

  products(
    actor: CatalogueActor,
    query: { categoryId?: string; readiness?: string; q?: string; cursor?: string },
  ): { data: ReturnType<typeof productOut>[]; nextCursor: string | null } | CatalogueFailure {
    let offset = 0;
    if (query.cursor !== undefined && query.cursor !== '') {
      offset = Number(query.cursor.replace(/^o/, ''));
      if (!/^o\d+$/.test(query.cursor))
        return { code: 'SYS-400', field: 'cursor', reason: 'invalid' };
    }
    const branchIds = branchesOf(actor);
    const q = query.q?.trim().toLowerCase() ?? '';
    // One value or several, comma-separated; not_ready for what the product itself lacks (gap 30).
    const wanted = new Set(
      (query.readiness ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x !== '')
        .flatMap((x) => (x === 'not_ready' ? NOT_READY : [x])),
    );
    const all = [...state.products.values()]
      .filter(inOrg(actor))
      .filter((p) => query.categoryId === undefined || p.categoryId === query.categoryId)
      .filter(
        (p) => q === '' || p.name.toLowerCase().includes(q) || (p.barcode ?? '').startsWith(q),
      )
      .sort((a, b) => (a.name === b.name ? a.id.localeCompare(b.id) : a.name < b.name ? -1 : 1))
      .map((p) => productOut(p, branchIds))
      .filter((p) => wanted.size === 0 || wanted.has(p.readiness));
    const data = all.slice(offset, offset + PAGE);
    return { data, nextCursor: offset + PAGE < all.length ? `o${offset + PAGE}` : null };
  },

  updateProduct(
    actor: CatalogueActor,
    productId: string,
    patch: {
      extraChecks?: boolean;
      soldThroughSkipa?: boolean;
      weightGrams?: number;
      categoryId?: string;
      reason: string;
    },
  ): ReturnType<typeof productOut> | CatalogueFailure {
    if (patch.reason.trim().length < 3)
      return { code: 'SYS-400', field: 'reason', reason: 'required' };
    if (
      patch.weightGrams !== undefined &&
      (!Number.isInteger(patch.weightGrams) ||
        patch.weightGrams < 1 ||
        patch.weightGrams > MAX_WEIGHT_GRAMS)
    )
      return { code: 'SYS-400', field: 'weightGrams', reason: 'out_of_range' };
    const product = state.products.get(productId);
    if (product === undefined || !inOrg(actor)(product)) return { code: 'SYS-404' };
    const from = product.categoryId === null ? undefined : state.categories.get(product.categoryId);
    let target = from;
    if (patch.categoryId !== undefined) {
      target = state.categories.get(patch.categoryId);
      if (target === undefined || !inOrg(actor)(target))
        return { code: 'SYS-400', field: 'categoryId', reason: 'not_found' };
    }
    const moving = patch.categoryId !== undefined && patch.categoryId !== product.categoryId;
    const extra = patch.extraChecks ?? product.extraChecks;
    // CT-03: a product that needs extra checks raises its category to extra; leaving a standard
    // extra category, it keeps the requirement as its own flag.
    const needs = needsExtraChecks({
      extraChecks: extra,
      from:
        moving && from !== undefined
          ? { kind: from.kind, level: from.checkLevel, floor: from.checkLevelFloor }
          : null,
    });
    if (patch.extraChecks !== undefined) product.extraChecks = patch.extraChecks;
    if (needs && moving && !extra) product.extraChecks = true;
    if (patch.soldThroughSkipa !== undefined) product.soldThroughSkipa = patch.soldThroughSkipa;
    if (patch.weightGrams !== undefined) product.weightGrams = patch.weightGrams;
    if (patch.categoryId !== undefined) product.categoryId = patch.categoryId;
    if (target !== undefined && needs && target.checkLevelFloor !== 'extra') {
      target.checkLevelFloor = 'extra';
      target.checkLevel = 'extra';
    }
    return productOut(product, branchesOf(actor));
  },

  /** TEMPORARY (staging-products.ts in the API): add a product by hand, or change one added so. */
  saveTestProduct(
    actor: CatalogueActor,
    input: {
      barcode: string;
      name: string;
      priceKobo: number;
      categoryId: string;
      weightGrams?: number;
    },
  ): ReturnType<typeof productOut> | (CatalogueFailure & { productName?: string }) {
    if (!isValidBarcode(input.barcode))
      return { code: 'SYS-400', field: 'barcode', reason: 'invalid' };
    const category = state.categories.get(input.categoryId);
    if (category === undefined || !inOrg(actor)(category))
      return { code: 'SYS-400', field: 'categoryId', reason: 'not_found' };
    const id = `test-${input.barcode}`;
    const taken = [...state.products.values()].find(
      (p) => inOrg(actor)(p) && p.barcode === input.barcode && p.id !== id,
    );
    if (taken !== undefined)
      return { code: 'SYS-400', field: 'barcode', reason: 'in_use', productName: taken.name };
    const branchIds = branchesOf(actor);
    const product: MockProduct = {
      id,
      organisationId: actor.organisationId,
      name: input.name,
      barcode: input.barcode,
      categoryId: input.categoryId,
      posDepartment: null,
      weightGrams: input.weightGrams ?? state.products.get(id)?.weightGrams ?? 500,
      soldByWeight: false,
      variablePrice: false,
      extraChecks: false,
      soldThroughSkipa: true,
      prices: branchIds.map((branchId) => ({
        branchId,
        priceKobo: input.priceKobo,
        priceSyncedAt: new Date().toISOString(),
        stockQty: null,
      })),
    };
    state.products.set(id, product);
    return productOut(product, branchIds);
  },

  /** CT-07: barcode,weight_grams rows; the mock applies good rows at once (the API in a job). */
  importWeights(actor: CatalogueActor, text: string): WeightFile | CatalogueFailure {
    if (text.trim() === '') return { code: 'SYS-400', field: 'file', reason: 'empty' };
    const lines = text.trim().split(/\r?\n/);
    const header = (lines[0] ?? '').split(',').map((h) => h.trim().toLowerCase());
    if (header[0] !== 'barcode' || header[1] !== 'weight_grams')
      return { code: 'SYS-400', field: 'file', reason: 'bad_header' };
    const rows = lines.slice(1).filter((l) => l.trim() !== '');
    let applied = 0;
    const errors: string[] = [];
    rows.forEach((line, i) => {
      // Line numbers count the header, as a spreadsheet shows them.
      const at = `Line ${String(i + 2)}`;
      const [barcode = '', grams = ''] = line.split(',').map((x) => x.trim());
      const weight = Number(grams);
      if (!Number.isInteger(weight) || weight < 1 || weight > MAX_WEIGHT_GRAMS) {
        errors.push(`${at}: weight “${grams}” isn’t whole grams from 1 to 100,000`);
        return;
      }
      const found = [...state.products.values()].filter(
        (p) => inOrg(actor)(p) && p.barcode === barcode,
      );
      if (found.length === 0) {
        errors.push(`${at}: no product with barcode ${barcode}`);
        return;
      }
      for (const p of found) p.weightGrams = weight;
      applied++;
    });
    const file: WeightFile = {
      id: crypto.randomUUID(),
      organisationId: actor.organisationId,
      rowCount: rows.length,
      createdAt: new Date().toISOString(),
      applied,
      rejected: rows.length - applied,
      errors: errors.slice(0, 20),
    };
    state.weightFiles.set(file.id, file);
    return file;
  },

  /** D-21: the 3 months before go-live, pilot organisations only. */
  recordBaseline(
    actor: CatalogueActor & { plan?: string },
    input: Omit<Baseline, 'agreedMarginBps' | 'recordedBy'> & { agreedMarginBps?: number },
  ): true | CatalogueFailure {
    if (!branchesOf(actor).includes(input.branchId)) return { code: 'AUTH-005' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.periodStart))
      return { code: 'SYS-400', field: 'periodStart', reason: 'invalid' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.periodEnd) || input.periodEnd < input.periodStart)
      return { code: 'SYS-400', field: 'periodEnd', reason: 'invalid' };
    const margin = input.agreedMarginBps ?? 300;
    if (!Number.isInteger(margin) || margin < 0 || margin > 2_000)
      return { code: 'SYS-400', field: 'agreedMarginBps', reason: 'out_of_range' };
    // CS-07: the loss programme is for pilot stores only (reports/service.ts pilotIn).
    if (actor.plan !== 'pilot') return { code: 'AUTH-005' };
    const category = state.categories.get(input.categoryId);
    if (category === undefined || !inOrg(actor)(category))
      return { code: 'SYS-400', field: 'categoryId', reason: 'not_found' };
    state.baselines.push({ ...input, agreedMarginBps: margin, recordedBy: actor.id });
    return true;
  },

  baselines: (): Baseline[] => state.baselines.map((b) => ({ ...b })),

  /** A weights import in the actor's organisation, for getPosFile. */
  weightFile(actor: { organisationId: string }, id: string): WeightFile | undefined {
    const f = state.weightFiles.get(id);
    return f === undefined || f.organisationId !== actor.organisationId ? undefined : { ...f };
  },
};
