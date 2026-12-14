// Only this file touches the catalogue tables (categories, products, branch prices, snapshots)
// and pos_files rows for catalogue imports.
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  like,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import {
  auditLogInAudit,
  branchCategories,
  standardCategories,
  branchProducts,
  branches,
  branchSettings,
  catalogueSnapshots,
  categories,
  posDepartmentMappings,
  posFiles,
  productPriceHistory,
  products,
} from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

// ---- categories --------------------------------------------------------------------------------

const categoryColumns = {
  id: categories.id,
  organisationId: categories.organisationId,
  name: categories.name,
  kind: categories.kind,
  checkLevel: categories.checkLevel,
  checkLevelFloor: categories.checkLevelFloor,
};

export async function listCategories(tx: Tx, organisationId: string) {
  return tx
    .select(categoryColumns)
    .from(categories)
    .where(eq(categories.organisationId, organisationId))
    .orderBy(asc(categories.name));
}

export async function lockCategory(tx: Tx, id: string) {
  const [row] = await tx
    .select(categoryColumns)
    .from(categories)
    .where(eq(categories.id, id))
    .for('update');
  return row;
}

export async function categoryByName(tx: Tx, organisationId: string, name: string) {
  const [row] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.organisationId, organisationId),
        sql`lower(${categories.name}) = lower(${name})`,
      ),
    );
  return row;
}

export async function insertCategory(
  tx: Tx,
  row: { organisationId: string; name: string; checkLevel: string; checkLevelFloor: string },
): Promise<string> {
  const [inserted] = await tx
    .insert(categories)
    .values({ ...row, kind: 'custom' })
    .returning({ id: categories.id });
  if (!inserted) throw new Error('category insert returned no row');
  return inserted.id;
}

export async function updateCategory(
  tx: Tx,
  id: string,
  set: Partial<{ name: string; checkLevel: string; checkLevelFloor: string }>,
  now: Date,
) {
  await tx
    .update(categories)
    .set({ ...set, updatedAt: now })
    .where(eq(categories.id, id));
}

export async function branchCategoryRows(tx: Tx, organisationId: string) {
  return tx
    .select({
      branchId: branchCategories.branchId,
      categoryId: branchCategories.categoryId,
      active: branchCategories.active,
      activatedAt: branchCategories.activatedAt,
    })
    .from(branchCategories)
    .where(eq(branchCategories.organisationId, organisationId));
}

export async function setBranchCategory(
  tx: Tx,
  row: {
    branchId: string;
    categoryId: string;
    organisationId: string;
    active: boolean;
    by: string;
  },
  now: Date,
) {
  const values = {
    branchId: row.branchId,
    categoryId: row.categoryId,
    organisationId: row.organisationId,
    active: row.active,
    // CT-08: the first activation date is the start of the loss comparison; keep it.
    activatedAt: row.active ? now : null,
    activatedBy: row.active ? row.by : null,
  };
  await tx
    .insert(branchCategories)
    .values(values)
    .onConflictDoUpdate({
      target: [branchCategories.branchId, branchCategories.categoryId],
      set: {
        active: row.active,
        activatedAt: row.active
          ? sql`coalesce(${branchCategories.activatedAt}, ${now.toISOString()}::timestamptz)`
          : branchCategories.activatedAt,
        activatedBy: row.active ? row.by : branchCategories.activatedBy,
      },
    });
}

export async function branchCategoryActive(tx: Tx, branchId: string, categoryId: string) {
  const [row] = await tx
    .select({ active: branchCategories.active })
    .from(branchCategories)
    .where(
      and(eq(branchCategories.branchId, branchId), eq(branchCategories.categoryId, categoryId)),
    );
  return row?.active ?? false;
}

export async function mapDepartments(
  tx: Tx,
  organisationId: string,
  departments: readonly string[],
  categoryId: string,
  by: string,
) {
  for (const posDepartment of departments) {
    await tx
      .insert(posDepartmentMappings)
      .values({ organisationId, posDepartment, categoryId, mappedBy: by })
      .onConflictDoUpdate({
        target: [posDepartmentMappings.organisationId, posDepartmentMappings.posDepartment],
        set: { categoryId, mappedBy: by },
      });
  }
}

export async function organisationBranchIds(tx: Tx, organisationId: string): Promise<string[]> {
  const rows = await tx
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.organisationId, organisationId));
  return rows.map((r) => r.id);
}

// ---- products ----------------------------------------------------------------------------------

const productColumns = {
  id: products.id,
  organisationId: products.organisationId,
  name: products.name,
  barcode: products.barcode,
  categoryId: products.categoryId,
  posDepartment: products.posDepartment,
  weightGrams: products.weightGrams,
  soldByWeight: products.soldByWeight,
  variablePrice: products.variablePrice,
  extraChecks: products.extraChecks,
  soldThroughSkipa: products.soldThroughSkipa,
};
export type ProductRow = Awaited<ReturnType<typeof lockProduct>> & object;

export async function lockProduct(tx: Tx, id: string) {
  const [row] = await tx
    .select(productColumns)
    .from(products)
    .where(eq(products.id, id))
    .for('update');
  return row;
}

/** Products (with the category they come from) for category membership changes. */
export async function productsForMove(
  tx: Tx,
  organisationId: string,
  selector: {
    ids?: readonly string[];
    barcodes?: readonly string[];
    departments?: readonly string[];
  },
) {
  const conditions = [];
  if (selector.ids?.length) conditions.push(inArray(products.id, [...selector.ids]));
  if (selector.barcodes?.length) conditions.push(inArray(products.barcode, [...selector.barcodes]));
  if (selector.departments?.length)
    conditions.push(inArray(products.posDepartment, [...selector.departments]));
  if (conditions.length === 0) return [];
  return tx
    .select({
      id: products.id,
      categoryId: products.categoryId,
      extraChecks: products.extraChecks,
      fromKind: categories.kind,
      fromLevel: categories.checkLevel,
      fromFloor: categories.checkLevelFloor,
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(
      and(
        eq(products.organisationId, organisationId),
        eq(products.deletedInPos, false),
        or(...conditions),
      ),
    );
}

export async function moveProducts(tx: Tx, ids: readonly string[], categoryId: string | null) {
  if (ids.length === 0) return;
  await tx
    .update(products)
    .set({ categoryId })
    .where(inArray(products.id, [...ids]));
}

export async function productsInCategory(tx: Tx, categoryId: string) {
  return tx
    .select({ extraChecks: products.extraChecks })
    .from(products)
    .where(and(eq(products.categoryId, categoryId), eq(products.deletedInPos, false)));
}

export async function updateProduct(
  tx: Tx,
  id: string,
  set: Partial<{
    extraChecks: boolean;
    soldThroughSkipa: boolean;
    weightGrams: number;
    weightSource: string;
    categoryId: string;
  }>,
) {
  await tx.update(products).set(set).where(eq(products.id, id));
}

export interface ProductPageFilter {
  organisationId: string;
  categoryId?: string | undefined;
  q?: string | undefined;
  after?: { name: string; id: string } | undefined;
  limit: number;
}

export async function productPage(tx: Tx, filter: ProductPageFilter) {
  const conditions = [
    eq(products.organisationId, filter.organisationId),
    eq(products.deletedInPos, false),
  ];
  if (filter.categoryId !== undefined) conditions.push(eq(products.categoryId, filter.categoryId));
  if (filter.q !== undefined && filter.q.trim() !== '') {
    const q = filter.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`);
    const match = or(ilike(products.name, `%${q}%`), like(products.barcode, `${q}%`));
    if (match) conditions.push(match);
  }
  if (filter.after) {
    const after = or(
      gt(products.name, filter.after.name),
      and(eq(products.name, filter.after.name), gt(products.id, filter.after.id)),
    );
    if (after) conditions.push(after);
  }
  return tx
    .select(productColumns)
    .from(products)
    .where(and(...conditions))
    .orderBy(asc(products.name), asc(products.id))
    .limit(filter.limit);
}

export async function branchPrices(
  tx: Tx,
  productIds: readonly string[],
  branchIds: readonly string[],
) {
  if (productIds.length === 0 || branchIds.length === 0) return [];
  return tx
    .select({
      productId: branchProducts.productId,
      branchId: branchProducts.branchId,
      priceKobo: branchProducts.priceKobo,
      stockQty: branchProducts.stockQty,
      priceSyncedAt: branchProducts.priceSyncedAt,
    })
    .from(branchProducts)
    .where(
      and(
        inArray(branchProducts.productId, [...productIds]),
        inArray(branchProducts.branchId, [...branchIds]),
      ),
    );
}

export async function productsByBarcode(
  tx: Tx,
  organisationId: string,
  barcodes: readonly string[],
) {
  if (barcodes.length === 0) return [];
  return tx
    .select({ id: products.id, barcode: products.barcode })
    .from(products)
    .where(
      and(
        eq(products.organisationId, organisationId),
        eq(products.deletedInPos, false),
        inArray(products.barcode, [...barcodes]),
      ),
    );
}

export async function setWeights(tx: Tx, rows: readonly { id: string; weightGrams: number }[]) {
  for (const row of rows) {
    await tx
      .update(products)
      .set({ weightGrams: row.weightGrams, weightSource: 'import' })
      .where(eq(products.id, row.id));
  }
}

/** Every product of the organisation with its category, for readiness counts. */
export async function readinessRows(tx: Tx, organisationId: string) {
  return tx
    .select({
      id: products.id,
      categoryId: products.categoryId,
      barcode: products.barcode,
      weightGrams: products.weightGrams,
      soldByWeight: products.soldByWeight,
      variablePrice: products.variablePrice,
      soldThroughSkipa: products.soldThroughSkipa,
    })
    .from(products)
    .where(and(eq(products.organisationId, organisationId), eq(products.deletedInPos, false)));
}

// ---- snapshots (SH-11) -------------------------------------------------------------------------

export async function branchForCatalogue(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({ id: branches.id, organisationId: branches.organisationId })
    .from(branches)
    .where(eq(branches.id, branchId));
  return row;
}

export async function staleHours(tx: Tx, branchId: string): Promise<number> {
  const [row] = await tx
    .select({ hours: branchSettings.stalePriceHours })
    .from(branchSettings)
    .where(eq(branchSettings.branchId, branchId));
  return row?.hours ?? 24;
}

/** What a branch sells: products with a barcode, a category and a price at the branch. */
export async function snapshotRows(tx: Tx, branchId: string) {
  return branchProductRows(tx, branchId, [
    isNotNull(products.barcode),
    isNotNull(products.categoryId),
  ]);
}

/** Named products as the branch prices them (cart quotes); missing ones are simply absent. */
export async function quoteRows(tx: Tx, branchId: string, productIds: readonly string[]) {
  if (productIds.length === 0) return [];
  return branchProductRows(tx, branchId, [inArray(products.id, [...productIds])]);
}

export async function posProductIds(tx: Tx, productIds: readonly string[]) {
  if (productIds.length === 0) return [];
  return tx
    .select({ id: products.id, posProductId: products.posProductId })
    .from(products)
    .where(inArray(products.id, [...productIds]));
}

/** What an order line keeps from the catalogue at the time of sale (DM-02). */
export async function saleRows(tx: Tx, branchId: string, productIds: readonly string[]) {
  if (productIds.length === 0) return [];
  return tx
    .select({
      id: products.id,
      barcode: products.barcode,
      name: products.name,
      categoryId: products.categoryId,
      categoryName: categories.name,
      checkLevel: categories.checkLevel,
      extraChecks: products.extraChecks,
      weightGrams: products.weightGrams,
      soldByWeight: products.soldByWeight,
      variablePrice: products.variablePrice,
      soldThroughSkipa: products.soldThroughSkipa,
      priceKobo: branchProducts.priceKobo,
      priceSyncedAt: branchProducts.priceSyncedAt,
      categoryActive: sql<boolean>`coalesce(${branchCategories.active}, false)`,
    })
    .from(branchProducts)
    .innerJoin(products, eq(products.id, branchProducts.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(
      branchCategories,
      and(
        eq(branchCategories.branchId, branchProducts.branchId),
        eq(branchCategories.categoryId, products.categoryId),
      ),
    )
    .where(
      and(
        eq(branchProducts.branchId, branchId),
        eq(products.deletedInPos, false),
        inArray(products.id, [...productIds]),
      ),
    );
}

function branchProductRows(tx: Tx, branchId: string, filters: SQL[]) {
  return tx
    .select({
      id: products.id,
      barcode: products.barcode,
      name: products.name,
      categoryId: products.categoryId,
      weightGrams: products.weightGrams,
      soldByWeight: products.soldByWeight,
      variablePrice: products.variablePrice,
      soldThroughSkipa: products.soldThroughSkipa,
      priceKobo: branchProducts.priceKobo,
      priceSyncedAt: branchProducts.priceSyncedAt,
      categoryActive: sql<boolean>`coalesce(${branchCategories.active}, false)`,
    })
    .from(branchProducts)
    .innerJoin(products, eq(products.id, branchProducts.productId))
    .leftJoin(
      branchCategories,
      and(
        eq(branchCategories.branchId, branchProducts.branchId),
        eq(branchCategories.categoryId, products.categoryId),
      ),
    )
    .where(and(eq(branchProducts.branchId, branchId), eq(products.deletedInPos, false), ...filters))
    .orderBy(asc(products.id));
}

export async function snapshotCategories(tx: Tx, organisationId: string, branchId: string) {
  return tx
    .select({
      id: categories.id,
      name: categories.name,
      active: sql<boolean>`coalesce(${branchCategories.active}, false)`,
    })
    .from(categories)
    .leftJoin(
      branchCategories,
      and(eq(branchCategories.categoryId, categories.id), eq(branchCategories.branchId, branchId)),
    )
    .where(eq(categories.organisationId, organisationId))
    .orderBy(asc(categories.name));
}

export async function latestSnapshot(tx: Tx, branchId: string) {
  const [row] = await tx
    .select({
      version: catalogueSnapshots.version,
      etag: catalogueSnapshots.etag,
      payloadGzip: catalogueSnapshots.payloadGzip,
      productCount: catalogueSnapshots.productCount,
      builtAt: catalogueSnapshots.builtAt,
    })
    .from(catalogueSnapshots)
    .where(eq(catalogueSnapshots.branchId, branchId))
    .orderBy(desc(catalogueSnapshots.version))
    .limit(1);
  return row;
}

export async function insertSnapshot(
  tx: Tx,
  row: {
    branchId: string;
    organisationId: string;
    version: number;
    etag: string;
    productCount: number;
    payloadGzip: Buffer;
    builtAt: Date;
  },
) {
  await tx.insert(catalogueSnapshots).values(row).onConflictDoNothing();
}

/** Keep the newest few versions; phones only ever need the latest. */
export async function pruneSnapshots(tx: Tx, branchId: string, keepFrom: number) {
  await tx
    .delete(catalogueSnapshots)
    .where(
      and(
        eq(catalogueSnapshots.branchId, branchId),
        sql`${catalogueSnapshots.version} < ${keepFrom}`,
      ),
    );
}

/** Branches with a price that went stale in the last window (catalogue.stale_price_check). */
export async function branchesWithNewlyStalePrices(tx: Tx, now: Date, windowMinutes: number) {
  const result = await tx.execute<{ branch_id: string }>(sql`
    SELECT DISTINCT bp.branch_id
    FROM branch_products bp
    LEFT JOIN branch_settings bs ON bs.branch_id = bp.branch_id
    WHERE bp.price_synced_at + make_interval(hours => coalesce(bs.stale_price_hours, 24))
          BETWEEN ${now.toISOString()}::timestamptz - make_interval(mins => ${windowMinutes})
              AND ${now.toISOString()}::timestamptz`);
  return result.rows.map((r) => r.branch_id);
}

// ---- POS files (catalogue imports) -------------------------------------------------------------

export async function posFileById(tx: Tx, organisationId: string, id: string) {
  const [row] = await tx
    .select(posFileColumns)
    .from(posFiles)
    .where(and(eq(posFiles.organisationId, organisationId), eq(posFiles.id, id)));
  return row;
}

/** Branch and category pairs with a loss baseline recorded (CT-08). */
export async function baselinePairs(tx: Tx, organisationId: string) {
  const result = await tx.execute<{ branch_id: string; category_id: string }>(sql`
    SELECT DISTINCT branch_id, category_id FROM loss_baselines
     WHERE organisation_id = ${organisationId}::uuid`);
  return new Set(result.rows.map((r) => `${r.branch_id}:${r.category_id}`));
}

export async function findPosFileBySha(tx: Tx, organisationId: string, sha256: Buffer) {
  const [row] = await tx
    .select(posFileColumns)
    .from(posFiles)
    .where(and(eq(posFiles.organisationId, organisationId), eq(posFiles.sha256, sha256)));
  return row;
}

const posFileColumns = {
  id: posFiles.id,
  organisationId: posFiles.organisationId,
  kind: posFiles.kind,
  direction: posFiles.direction,
  businessDate: posFiles.businessDate,
  status: posFiles.status,
  rowCount: posFiles.rowCount,
  storageKey: posFiles.storageKey,
  errorDetail: posFiles.errorDetail,
  createdAt: posFiles.createdAt,
};

export async function insertPosFile(
  tx: Tx,
  row: {
    id: string;
    organisationId: string;
    kind: 'weights' | 'products';
    storageKey: string;
    sha256: Buffer;
    rowCount: number;
    createdBy: string;
  },
) {
  const [inserted] = await tx
    .insert(posFiles)
    .values({ ...row, direction: 'inbound', status: 'received' })
    .returning(posFileColumns);
  if (!inserted) throw new Error('pos file insert returned no row');
  return inserted;
}

export async function lockPosFile(tx: Tx, id: string) {
  const [row] = await tx
    .select(posFileColumns)
    .from(posFiles)
    .where(eq(posFiles.id, id))
    .for('update');
  return row;
}

export async function finishPosFile(
  tx: Tx,
  id: string,
  status: 'processed' | 'rejected',
  errorDetail: string | null,
) {
  await tx.update(posFiles).set({ status, errorDetail }).where(eq(posFiles.id, id));
}

// ---- audit -------------------------------------------------------------------------------------

export async function insertAudit(
  tx: Tx,
  row: {
    actorId: string;
    actorRole: string;
    organisationId: string | null;
    branchId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    before: unknown;
    after: unknown;
    reason: string | null;
    requestId: string | null;
    ipHash: Buffer | null;
  },
) {
  await tx.insert(auditLogInAudit).values({ actorType: 'user', ...row });
}

/** Products that carry extra checks out of their standard category keep them (CT-03). */
export async function markExtraChecks(tx: Tx, ids: readonly string[]) {
  if (ids.length === 0) return;
  await tx
    .update(products)
    .set({ extraChecks: true })
    .where(inArray(products.id, [...ids]));
}

// ---- POS catalogue sync (PO-01, PO-02, PO-10) ------------------------------------------------------

/** Every product of the organisation, as the sync compares it with what the POS sent. */
export async function productsForSync(tx: Tx, organisationId: string) {
  return tx
    .select({
      id: products.id,
      posProductId: products.posProductId,
      barcode: products.barcode,
      name: products.name,
      posDepartment: products.posDepartment,
      categoryId: products.categoryId,
      variablePrice: products.variablePrice,
      soldByWeight: products.soldByWeight,
      deletedInPos: products.deletedInPos,
    })
    .from(products)
    .where(eq(products.organisationId, organisationId));
}

export async function branchProductsForSync(tx: Tx, organisationId: string) {
  return tx
    .select({
      branchId: branchProducts.branchId,
      productId: branchProducts.productId,
      priceKobo: branchProducts.priceKobo,
      stockQty: branchProducts.stockQty,
    })
    .from(branchProducts)
    .where(eq(branchProducts.organisationId, organisationId));
}

export async function departmentMappings(tx: Tx, organisationId: string) {
  return tx
    .select({
      posDepartment: posDepartmentMappings.posDepartment,
      categoryId: posDepartmentMappings.categoryId,
    })
    .from(posDepartmentMappings)
    .where(eq(posDepartmentMappings.organisationId, organisationId));
}

export async function branchCodes(tx: Tx, organisationId: string) {
  return tx
    .select({ id: branches.id, code: branches.code })
    .from(branches)
    .where(eq(branches.organisationId, organisationId));
}

export interface SyncedProduct {
  id: string;
  posProductId: string;
  barcode: string | null;
  name: string;
  posDepartment: string | null;
  categoryId: string | null;
  variablePrice: boolean;
  soldByWeight: boolean;
  deletedInPos: boolean;
}

/**
 * Insert new products and update changed ones in one statement. Store-owned fields (weight,
 * extra checks, till-only) are never touched; the category only when the sync assigns one.
 */
export async function upsertSyncedProducts(
  tx: Tx,
  organisationId: string,
  rows: readonly SyncedProduct[],
  now: Date,
) {
  if (rows.length === 0) return;
  await tx.execute(sql`
    INSERT INTO products (id, organisation_id, pos_product_id, barcode, name, pos_department,
                          category_id, variable_price, sold_by_weight, deleted_in_pos)
    SELECT r.id, ${organisationId}::uuid, r.pos_product_id, r.barcode, r.name, r.pos_department,
           r.category_id, r.variable_price, r.sold_by_weight, r.deleted_in_pos
    FROM jsonb_to_recordset(${JSON.stringify(
      rows.map((r) => ({
        id: r.id,
        pos_product_id: r.posProductId,
        barcode: r.barcode,
        name: r.name,
        pos_department: r.posDepartment,
        category_id: r.categoryId,
        variable_price: r.variablePrice,
        sold_by_weight: r.soldByWeight,
        deleted_in_pos: r.deletedInPos,
      })),
    )}::jsonb) AS r(id uuid, pos_product_id text, barcode text, name text, pos_department text,
                   category_id uuid, variable_price boolean, sold_by_weight boolean,
                   deleted_in_pos boolean)
    ON CONFLICT (organisation_id, pos_product_id) DO UPDATE SET
      barcode = excluded.barcode,
      name = excluded.name,
      pos_department = excluded.pos_department,
      category_id = coalesce(products.category_id, excluded.category_id),
      variable_price = excluded.variable_price,
      sold_by_weight = excluded.sold_by_weight,
      deleted_in_pos = excluded.deleted_in_pos,
      updated_at = ${now.toISOString()}::timestamptz`);
}

export interface SyncedPrice {
  branchId: string;
  productId: string;
  priceKobo: number;
  stockQty: number | null;
}

/** Branch prices and stock; every price the POS confirms counts as freshly synced (12.4). */
export async function upsertBranchPrices(
  tx: Tx,
  organisationId: string,
  rows: readonly SyncedPrice[],
  now: Date,
) {
  if (rows.length === 0) return;
  await tx.execute(sql`
    INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty,
                                 price_synced_at, updated_at)
    SELECT r.branch_id, r.product_id, ${organisationId}::uuid, r.price_kobo, r.stock_qty,
           ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz
    FROM jsonb_to_recordset(${JSON.stringify(
      rows.map((r) => ({
        branch_id: r.branchId,
        product_id: r.productId,
        price_kobo: r.priceKobo,
        stock_qty: r.stockQty,
      })),
    )}::jsonb) AS r(branch_id uuid, product_id uuid, price_kobo bigint, stock_qty integer)
    ON CONFLICT (branch_id, product_id) DO UPDATE SET
      price_kobo = excluded.price_kobo,
      stock_qty = excluded.stock_qty,
      price_synced_at = excluded.price_synced_at,
      updated_at = CASE
        WHEN branch_products.price_kobo IS DISTINCT FROM excluded.price_kobo
          OR branch_products.stock_qty IS DISTINCT FROM excluded.stock_qty
        THEN excluded.updated_at ELSE branch_products.updated_at END`);
}

/** TEMPORARY (staging-products.ts): when a product's prices count as synced. */
export async function dateBranchPrices(tx: Tx, productId: string, syncedAt: Date) {
  await tx
    .update(branchProducts)
    .set({ priceSyncedAt: syncedAt })
    .where(eq(branchProducts.productId, productId));
}

export async function insertPriceHistory(
  tx: Tx,
  organisationId: string,
  rows: readonly { branchId: string; productId: string; priceKobo: number }[],
  source: 'pos_api' | 'pos_push' | 'pos_file',
  syncRunId: string,
  now: Date,
) {
  if (rows.length === 0) return;
  // Batches keep each statement well under the bind-parameter limit.
  for (let i = 0; i < rows.length; i += 2_000) {
    await tx.insert(productPriceHistory).values(
      rows.slice(i, i + 2_000).map((r) => ({
        organisationId,
        branchId: r.branchId,
        productId: r.productId,
        priceKobo: r.priceKobo,
        source,
        syncRunId,
        recordedAt: now,
      })),
    );
  }
}

// ---- standard categories (7.2, super admin) -----------------------------------------------------

const standardColumns = {
  id: standardCategories.id,
  key: standardCategories.key,
  name: standardCategories.name,
  description: standardCategories.description,
  defaultCheckLevel: standardCategories.defaultCheckLevel,
  active: standardCategories.active,
};

export async function listStandardCategories(tx: Tx) {
  return tx
    .select(standardColumns)
    .from(standardCategories)
    .orderBy(asc(standardCategories.sortOrder), asc(standardCategories.name));
}

/** Locked for an edit (gap 99). */
export async function lockStandardCategory(tx: Tx, id: string) {
  const [row] = await tx
    .select(standardColumns)
    .from(standardCategories)
    .where(eq(standardCategories.id, id))
    .for('update');
  return row;
}

export async function updateStandardCategory(
  tx: Tx,
  id: string,
  set: Partial<{
    name: string;
    description: string;
    defaultCheckLevel: 'standard' | 'extra';
    active: boolean;
  }>,
) {
  const [row] = await tx
    .update(standardCategories)
    .set(set)
    .where(eq(standardCategories.id, id))
    .returning(standardColumns);
  return row;
}

/** Null when the key is taken. */
export async function insertStandardCategory(
  tx: Tx,
  row: {
    key: string;
    name: string;
    description: string;
    defaultCheckLevel: 'standard' | 'extra';
    active: boolean;
  },
) {
  const [created] = await tx
    .insert(standardCategories)
    .values(row)
    .onConflictDoNothing()
    .returning(standardColumns);
  return created ?? null;
}
