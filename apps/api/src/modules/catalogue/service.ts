// Catalogue (PRD 7; CT-01–09, SH-10–12, PO-01). Prices and stock come from the POS only; stores
// decide categories, check levels, till-only products and weights. Every change that affects what
// a shopper can scan rebuilds the branch snapshots (debounced job), which phones cache by ETag.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import {
  allowedCheckLevel,
  catalogueStatus,
  checkLevelFloor,
  isPriceStale,
  isValidBarcode,
  needsExtraChecks,
  readiness,
  type CheckLevel,
  type Readiness,
} from '@skipa/domain/catalogue';
import { hasPermission } from '@skipa/domain/rbac';

import type { StaffIdentity } from '../../platform/auth.ts';
import { currentRequestId } from '../../platform/context.ts';
import type { PiiCrypto } from '../../platform/crypto.ts';
import { readCsvTable } from '../../platform/csv.ts';
import type { Database, Tx } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import { uuidv7 } from '../../platform/ids.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import * as repo from './repo.ts';
import type { TestProduct } from './staging-products.ts';
import { planSync, type SyncError, type SyncInput } from './sync.ts';

const PAGE = 50;
const MAX_WEIGHT_GRAMS = 100_000;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** Test products (staging-products.ts): no POS confirms their price, so it is dated a year ahead. */
const TEST_PRICE_LASTS_MS = 365 * 24 * 3_600_000;
const TEST_WEIGHT_GRAMS = 500;
/** Debounce for snapshot rebuilds (brief §8: 30 s, one per branch). */
export const REBUILD_DEBOUNCE_SECONDS = 30;

export interface ActorContext {
  actor: StaffIdentity;
  ip: string;
}

export interface CatalogueDeps {
  db: Database;
  queue: Enqueuer;
  crypto: PiiCrypto;
  logger: Logger;
  filesDir: string;
  now?: () => Date;
}

export interface CatalogueJson {
  branchId: string;
  version: number;
  generatedAt: string;
  categories: { id: string; name: string; active: boolean }[];
  products: {
    id: string;
    barcode: string;
    name: string;
    priceKobo: number;
    categoryId: string;
    status: ReturnType<typeof catalogueStatus>;
  }[];
}

export type CatalogueResponse =
  | { notModified: true; etag: string; version: number }
  | { notModified: false; etag: string; version: number; gzip: Buffer };

function invalid(field: string, reason: string, message: string, extra: object = {}) {
  return new AppError('SYS-400', { message, details: { field, reason, ...extra } });
}

type MoveRow = Awaited<ReturnType<typeof repo.productsForMove>>[number];

function carries(p: MoveRow): boolean {
  return needsExtraChecks({
    extraChecks: p.extraChecks,
    from:
      p.fromKind === null
        ? null
        : {
            kind: p.fromKind as 'standard' | 'custom',
            level: (p.fromLevel ?? 'standard') as CheckLevel,
            floor: (p.fromFloor ?? 'standard') as CheckLevel,
          },
  });
}

function encodeCursor(row: { name: string; id: string }) {
  return Buffer.from(JSON.stringify([row.name, row.id])).toString('base64url');
}

function decodeCursor(cursor: string | undefined) {
  if (cursor === undefined || cursor === '') return undefined;
  try {
    const [name, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown[];
    if (typeof name === 'string' && typeof id === 'string') return { name, id };
  } catch {
    // fall through
  }
  throw invalid('cursor', 'invalid', 'invalid cursor');
}

/**
 * What an inbound file's import did, read back from its status and error detail ("N applied, M
 * rejected. line 2: …; line 9: …"). Null while it waits.
 */
function posFileResult(row: { status: string; rowCount: number; errorDetail: string | null }) {
  if (row.status !== 'processed' && row.status !== 'rejected') return null;
  if (row.errorDetail === null)
    return row.status === 'processed'
      ? { applied: row.rowCount, rejected: 0, errors: [] }
      : { applied: 0, rejected: row.rowCount, errors: [] };
  const counts = /^(\d+) applied, (\d+) rejected\.\s*(.*)$/s.exec(row.errorDetail);
  if (!counts) return { applied: 0, rejected: row.rowCount, errors: [row.errorDetail] };
  const rest = counts[3] ?? '';
  return {
    applied: Number(counts[1]),
    rejected: Number(counts[2]),
    errors: rest === '' ? [] : rest.split('; '),
  };
}

/**
 * `?readiness=`: one value, several comma-separated, or not_ready for what the product itself
 * lacks before it can sell (the scanner's "not ready": no barcode or weight, by weight, variable).
 */
function readinessFilter(text: string | undefined): (r: Readiness) => boolean {
  const values = new Set(
    (text ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v !== ''),
  );
  if (values.size === 0) return () => true;
  return (r) => values.has(r) || (values.has('not_ready') && catalogueStatus(r) === 'not_ready');
}

export class CatalogueService {
  private readonly deps: CatalogueDeps;
  private readonly now: () => Date;

  constructor(deps: CatalogueDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => new Date());
  }

  // ---- access ---------------------------------------------------------------------------------

  private organisationOf(actor: StaffIdentity): string {
    if (actor.organisationId === null)
      throw new AppError('AUTH-005', { message: 'store routes need an organisation' });
    return actor.organisationId;
  }

  private scoped<T>(actor: StaffIdentity, fn: (tx: Tx, organisationId: string) => Promise<T>) {
    const organisationId = this.organisationOf(actor);
    return this.deps.db.withScopedTx({ organisationIds: [organisationId] }, (tx) =>
      fn(tx, organisationId),
    );
  }

  private requireCatalogueUpdate(actor: StaffIdentity) {
    if (!hasPermission(actor.role, 'catalogue.update'))
      throw new AppError('AUTH-005', { message: 'missing permission catalogue.update' });
  }

  /** Head office sees every branch of the organisation; others their assigned branches. */
  private async branchesOf(tx: Tx, actor: StaffIdentity, organisationId: string) {
    const all = await repo.organisationBranchIds(tx, organisationId);
    return actor.role === 'head_office_admin'
      ? all
      : all.filter((b) => actor.branchIds.includes(b));
  }

  private async audit(
    tx: Tx,
    context: ActorContext,
    organisationId: string,
    branchId: string | null,
    action: string,
    target: { type: string; id: string },
    before: unknown,
    after: unknown,
    reason: string | null,
  ) {
    await repo.insertAudit(tx, {
      actorId: context.actor.id,
      actorRole: context.actor.role,
      organisationId,
      branchId,
      action,
      targetType: target.type,
      targetId: target.id,
      before,
      after,
      reason,
      requestId: currentRequestId() ?? null,
      ipHash: this.deps.crypto.lookupKey('ip', context.ip),
    });
  }

  /** Rebuild snapshots of these branches, at most once per 30 s each (in the caller's tx). */
  private async rebuild(tx: Tx, branchIds: readonly string[]) {
    for (const branchId of branchIds) {
      await this.deps.queue.enqueue(
        tx,
        'catalogue.rebuild_snapshot',
        { branchId },
        {
          singletonKey: branchId,
          singletonSeconds: REBUILD_DEBOUNCE_SECONDS,
          singletonNextSlot: true,
        },
      );
    }
  }

  // ---- categories (CT-01–03, CT-06, CT-09) ----------------------------------------------------

  async listCategories(actor: StaffIdentity) {
    return this.scoped(actor, (tx, organisationId) => this.categoriesIn(tx, actor, organisationId));
  }

  /** Categories with per-branch switches and readiness counts (CT-06) for the actor's branches. */
  private async categoriesIn(tx: Tx, actor: StaffIdentity, organisationId: string) {
    const branchIds = await this.branchesOf(tx, actor, organisationId);
    const list = await repo.listCategories(tx, organisationId);
    const toggles = await repo.branchCategoryRows(tx, organisationId);
    const baselines = await repo.baselinePairs(tx, organisationId);
    const productRows = await repo.readinessRows(tx, organisationId);
    const stock = await repo.branchPrices(
      tx,
      productRows.map((p) => p.id),
      branchIds,
    );
    const outOfStock = new Set(stock.filter((x) => x.stockQty === 0).map((x) => x.productId));
    return list.map((c) => {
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
      for (const p of productRows) {
        if (p.categoryId !== c.id) continue;
        counts.total++;
        // Product-level readiness; branch switches and prices show per branch.
        const r = readiness({ ...p, categoryActive: true, priceStale: false });
        if (r === 'ready') counts.ready++;
        else if (r === 'missing_weight') counts.missingWeight++;
        else if (r === 'missing_barcode') counts.missingBarcode++;
        else if (r === 'till_only') counts.tillOnly++;
        else if (r === 'variable_price') counts.variablePrice++;
        else if (r === 'sold_by_weight') counts.soldByWeight++;
        if (outOfStock.has(p.id)) counts.outOfStock++;
      }
      return {
        id: c.id,
        name: c.name,
        kind: c.kind as 'standard' | 'custom',
        checkLevel: c.checkLevel as CheckLevel,
        checkLevelFloor: c.checkLevelFloor as CheckLevel,
        branches: branchIds.map((branchId) => {
          const t = toggles.find((x) => x.branchId === branchId && x.categoryId === c.id);
          return {
            branchId,
            active: t?.active ?? false,
            activatedAt: t?.activatedAt?.toISOString() ?? null,
            hasBaseline: baselines.has(`${branchId}:${c.id}`),
          };
        }),
        readiness: counts,
      };
    });
  }

  private async categoryOut(tx: Tx, actor: StaffIdentity, organisationId: string, id: string) {
    const found = (await this.categoriesIn(tx, actor, organisationId)).find((c) => c.id === id);
    if (!found) throw new Error('category vanished inside its transaction');
    return found;
  }

  async createCategory(
    context: ActorContext,
    input: {
      name: string;
      checkLevel?: CheckLevel | undefined;
      productIds?: string[] | undefined;
      barcodes?: string[] | undefined;
      posDepartments?: string[] | undefined;
    },
  ) {
    const { actor } = context;
    this.requireCatalogueUpdate(actor);
    const name = input.name.trim();
    if (name.length < 2 || name.length > 60)
      throw invalid('name', 'length', 'category name must be 2–60 characters');
    return this.scoped(actor, async (tx, organisationId) => {
      if (await repo.categoryByName(tx, organisationId, name))
        throw invalid('name', 'already_exists', 'a category with this name already exists');
      const moving = await repo.productsForMove(tx, organisationId, {
        ids: input.productIds,
        barcodes: input.barcodes,
        departments: input.posDepartments,
      });
      const floor = checkLevelFloor({
        currentFloor: 'standard',
        products: moving.map((p) => ({ needsExtraChecks: carries(p) })),
      });
      const level = input.checkLevel ?? floor;
      if (!allowedCheckLevel(level, floor))
        throw invalid('checkLevel', 'below_floor', 'these products need extra checks', { floor });
      const id = await repo.insertCategory(tx, {
        organisationId,
        name,
        checkLevel: level,
        checkLevelFloor: floor,
      });
      await repo.moveProducts(
        tx,
        moving.map((p) => p.id),
        id,
      );
      await repo.markExtraChecks(
        tx,
        moving.filter((p) => carries(p) && !p.extraChecks).map((p) => p.id),
      );
      if (input.posDepartments?.length)
        await repo.mapDepartments(tx, organisationId, input.posDepartments, id, actor.id);
      await this.audit(
        tx,
        context,
        organisationId,
        null,
        'category.create',
        { type: 'category', id },
        null,
        {
          name,
          checkLevel: level,
          checkLevelFloor: floor,
          productCount: moving.length,
        },
        null,
      );
      await this.rebuild(tx, await repo.organisationBranchIds(tx, organisationId));
      return this.categoryOut(tx, actor, organisationId, id);
    });
  }

  async updateCategory(
    context: ActorContext,
    categoryId: string,
    patch: {
      name?: string | undefined;
      checkLevel?: CheckLevel | undefined;
      addProductIds?: string[] | undefined;
      removeProductIds?: string[] | undefined;
    },
  ) {
    const { actor } = context;
    this.requireCatalogueUpdate(actor);
    return this.scoped(actor, async (tx, organisationId) => {
      const category = await repo.lockCategory(tx, categoryId);
      if (!category || category.organisationId !== organisationId)
        throw new AppError('SYS-404', { message: 'no such category' });
      const before = {
        name: category.name,
        checkLevel: category.checkLevel,
        checkLevelFloor: category.checkLevelFloor,
      };
      const set: { name?: string; checkLevel?: string; checkLevelFloor?: string } = {};

      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (name.length < 2 || name.length > 60)
          throw invalid('name', 'length', 'category name must be 2–60 characters');
        const clash = await repo.categoryByName(tx, organisationId, name);
        if (clash && clash.id !== categoryId)
          throw invalid('name', 'already_exists', 'a category with this name already exists');
        set.name = name;
      }

      const adding = await repo.productsForMove(tx, organisationId, { ids: patch.addProductIds });
      const arriving = adding.filter((p) => p.categoryId !== categoryId);
      const floor = checkLevelFloor({
        currentFloor: category.checkLevelFloor as CheckLevel,
        products: arriving.map((p) => ({ needsExtraChecks: carries(p) })),
      });
      const level = patch.checkLevel ?? (category.checkLevel as CheckLevel);
      if (!allowedCheckLevel(level, floor))
        throw invalid('checkLevel', 'below_floor', 'this category needs extra checks', { floor });
      if (floor !== category.checkLevelFloor) set.checkLevelFloor = floor;
      if (level !== category.checkLevel) set.checkLevel = level;

      await repo.moveProducts(
        tx,
        arriving.map((p) => p.id),
        categoryId,
      );
      await repo.markExtraChecks(
        tx,
        arriving.filter((p) => carries(p) && !p.extraChecks).map((p) => p.id),
      );
      // Removed products have no category until they are put in another (not sellable meanwhile).
      const removing = (
        await repo.productsForMove(tx, organisationId, { ids: patch.removeProductIds })
      ).filter((p) => p.categoryId === categoryId);
      await repo.moveProducts(
        tx,
        removing.map((p) => p.id),
        null,
      );
      if (Object.keys(set).length > 0) await repo.updateCategory(tx, categoryId, set, this.now());

      await this.audit(
        tx,
        context,
        organisationId,
        null,
        'category.update',
        { type: 'category', id: categoryId },
        before,
        { ...before, ...set, added: arriving.length, removed: removing.length },
        null,
      );
      await this.rebuild(tx, await repo.organisationBranchIds(tx, organisationId));
      return this.categoryOut(tx, actor, organisationId, categoryId);
    });
  }

  /** CT-01: switch a category on or off at one branch (logged, CT-09). */
  async toggleBranchCategory(
    context: ActorContext,
    branchId: string,
    categoryId: string,
    input: { active: boolean; reason: string },
  ) {
    const { actor } = context;
    this.requireCatalogueUpdate(actor);
    const reason = input.reason.trim();
    if (reason.length < 3) throw invalid('reason', 'required', 'give a reason');
    return this.scoped(actor, async (tx, organisationId) => {
      const branchIds = await this.branchesOf(tx, actor, organisationId);
      if (!branchIds.includes(branchId))
        throw new AppError('AUTH-005', { message: 'no access to this branch' });
      const category = await repo.lockCategory(tx, categoryId);
      if (!category || category.organisationId !== organisationId)
        throw new AppError('SYS-404', { message: 'no such category' });
      const wasActive = await repo.branchCategoryActive(tx, branchId, categoryId);
      if (wasActive !== input.active) {
        await repo.setBranchCategory(
          tx,
          { branchId, categoryId, organisationId, active: input.active, by: actor.id },
          this.now(),
        );
        await this.audit(
          tx,
          context,
          organisationId,
          branchId,
          input.active ? 'category.switch_on' : 'category.switch_off',
          { type: 'category', id: categoryId },
          { active: wasActive },
          { active: input.active },
          reason,
        );
        await this.rebuild(tx, [branchId]);
      }
      return this.categoryOut(tx, actor, organisationId, categoryId);
    });
  }

  // ---- products (CT-04, CT-05, CT-07) -----------------------------------------------------------

  private async productOut(
    tx: Tx,
    rows: readonly NonNullable<Awaited<ReturnType<typeof repo.lockProduct>>>[],
    branchIds: readonly string[],
    organisationId: string,
  ) {
    const now = this.now();
    const prices = await repo.branchPrices(
      tx,
      rows.map((r) => r.id),
      branchIds,
    );
    const toggles = await repo.branchCategoryRows(tx, organisationId);
    const staleByBranch = new Map<string, number>();
    for (const b of branchIds) staleByBranch.set(b, await repo.staleHours(tx, b));
    return rows.map((p) => {
      const own = prices.filter((x) => x.productId === p.id);
      // On at any of the actor's branches; stale only if stale everywhere it is priced.
      const categoryActive = toggles.some(
        (t) => t.categoryId === p.categoryId && t.active && branchIds.includes(t.branchId),
      );
      const priceStale =
        own.length > 0 &&
        own.every((x) => isPriceStale(x.priceSyncedAt, staleByBranch.get(x.branchId) ?? 24, now));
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
        branchPrices: own.map((x) => ({
          branchId: x.branchId,
          priceKobo: x.priceKobo,
          priceSyncedAt: x.priceSyncedAt.toISOString(),
          stockQty: x.stockQty,
        })),
      };
    });
  }

  async listProducts(
    actor: StaffIdentity,
    query: { categoryId?: string; readiness?: string; q?: string; cursor?: string },
  ) {
    return this.scoped(actor, async (tx, organisationId) => {
      const branchIds = await this.branchesOf(tx, actor, organisationId);
      const wanted = readinessFilter(query.readiness);
      let after = decodeCursor(query.cursor);
      const out: Awaited<ReturnType<CatalogueService['productOut']>> = [];
      let more = true;
      // A readiness filter is applied after computing readiness, so read pages until full.
      for (let round = 0; round < 40 && out.length < PAGE && more; round++) {
        const rows = await repo.productPage(tx, {
          organisationId,
          categoryId: query.categoryId,
          q: query.q,
          after,
          limit: PAGE,
        });
        more = rows.length === PAGE;
        const last = rows.at(-1);
        if (last) after = { name: last.name, id: last.id };
        const shaped = await this.productOut(tx, rows, branchIds, organisationId);
        for (const p of shaped) {
          if (wanted(p.readiness)) {
            out.push(p);
            if (out.length === PAGE) {
              after = { name: p.name, id: p.id };
              more = true;
              break;
            }
          }
        }
      }
      return { data: out, nextCursor: more && after ? encodeCursor(after) : null };
    });
  }

  async updateProduct(
    context: ActorContext,
    productId: string,
    patch: {
      extraChecks?: boolean | undefined;
      soldThroughSkipa?: boolean | undefined;
      weightGrams?: number | undefined;
      categoryId?: string | undefined;
      reason: string;
    },
  ) {
    const { actor } = context;
    this.requireCatalogueUpdate(actor);
    const reason = patch.reason.trim();
    if (reason.length < 3) throw invalid('reason', 'required', 'give a reason');
    if (patch.weightGrams !== undefined && patch.weightGrams > MAX_WEIGHT_GRAMS)
      throw invalid('weightGrams', 'out_of_range', `weight must be at most ${MAX_WEIGHT_GRAMS} g`);
    return this.scoped(actor, async (tx, organisationId) => {
      const product = await repo.lockProduct(tx, productId);
      if (!product || product.organisationId !== organisationId)
        throw new AppError('SYS-404', { message: 'no such product' });
      const before = {
        extraChecks: product.extraChecks,
        soldThroughSkipa: product.soldThroughSkipa,
        weightGrams: product.weightGrams,
        categoryId: product.categoryId,
      };
      const set: Parameters<typeof repo.updateProduct>[2] = {};
      if (patch.extraChecks !== undefined) set.extraChecks = patch.extraChecks;
      if (patch.soldThroughSkipa !== undefined) set.soldThroughSkipa = patch.soldThroughSkipa;
      if (patch.weightGrams !== undefined) {
        set.weightGrams = patch.weightGrams;
        set.weightSource = 'store';
      }
      let from: { kind: 'standard' | 'custom'; level: CheckLevel; floor: CheckLevel } | null = null;
      if (product.categoryId !== null) {
        const current = await repo.lockCategory(tx, product.categoryId);
        if (current)
          from = {
            kind: current.kind as 'standard' | 'custom',
            level: current.checkLevel as CheckLevel,
            floor: current.checkLevelFloor as CheckLevel,
          };
      }
      const targetId = patch.categoryId ?? product.categoryId;
      const moving = patch.categoryId !== undefined && patch.categoryId !== product.categoryId;
      if (patch.categoryId !== undefined) {
        const target = await repo.lockCategory(tx, patch.categoryId);
        if (!target || target.organisationId !== organisationId)
          throw invalid('categoryId', 'not_found', 'no such category');
        set.categoryId = patch.categoryId;
      }
      // CT-03: a product that needs extra checks raises the floor (and level) of the category it
      // is in; leaving a standard extra category, it keeps the requirement as its own flag.
      const needs = needsExtraChecks({
        extraChecks: patch.extraChecks ?? product.extraChecks,
        from: moving ? from : null,
      });
      if (needs && moving && !(patch.extraChecks ?? product.extraChecks)) set.extraChecks = true;
      let raised: string | null = null;
      if (targetId !== null && needs) {
        const target = await repo.lockCategory(tx, targetId);
        if (target && target.checkLevelFloor !== 'extra') {
          await repo.updateCategory(
            tx,
            target.id,
            { checkLevelFloor: 'extra', checkLevel: 'extra' },
            this.now(),
          );
          raised = target.id;
        }
      }
      if (Object.keys(set).length > 0) await repo.updateProduct(tx, productId, set);
      await this.audit(
        tx,
        context,
        organisationId,
        null,
        'product.update',
        { type: 'product', id: productId },
        before,
        { ...before, ...set, ...(raised !== null && { raisedCategoryToExtra: raised }) },
        reason,
      );
      const branchIds = await repo.organisationBranchIds(tx, organisationId);
      await this.rebuild(tx, branchIds);
      const updated = await repo.lockProduct(tx, productId);
      if (!updated) throw new Error('product vanished inside its transaction');
      const [out] = await this.productOut(
        tx,
        [updated],
        await this.branchesOf(tx, actor, organisationId),
        organisationId,
      );
      return out;
    });
  }

  // ---- weights import (CT-07) ---------------------------------------------------------------------

  async uploadWeights(context: ActorContext, file: { data: Buffer; filename: string | null }) {
    const { actor } = context;
    this.requireCatalogueUpdate(actor);
    if (file.data.length === 0) throw invalid('file', 'empty', 'the file is empty');
    if (file.data.length > MAX_UPLOAD_BYTES)
      throw invalid('file', 'too_large', 'the file is larger than 5 MB');
    let rowCount: number;
    try {
      rowCount = readCsvTable(file.data.toString('utf8'), ['barcode', 'weight_grams']).records
        .length;
    } catch (error) {
      throw invalid(
        'file',
        'bad_header',
        error instanceof Error ? error.message : 'unreadable CSV',
      );
    }
    const sha256 = createHash('sha256').update(file.data).digest();
    return this.scoped(actor, async (tx, organisationId) => {
      // The same file twice is one import.
      const existing = await repo.findPosFileBySha(tx, organisationId, sha256);
      if (existing) return this.posFileOut(existing);
      const id = uuidv7(this.now().getTime());
      const storageKey = join('pos-files', organisationId, `${id}.csv`);
      const path = join(this.deps.filesDir, storageKey);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.data, { mode: 0o640 });
      const row = await repo.insertPosFile(tx, {
        id,
        organisationId,
        kind: 'weights',
        storageKey,
        sha256,
        rowCount,
        createdBy: actor.id,
      });
      await this.deps.queue.enqueue(tx, 'pos.import_file', { posFileId: id });
      await this.audit(
        tx,
        context,
        organisationId,
        null,
        'catalogue.weights_upload',
        { type: 'pos_file', id },
        null,
        {
          rowCount,
        },
        null,
      );
      return this.posFileOut(row);
    });
  }

  posFileOut(row: NonNullable<Awaited<ReturnType<typeof repo.lockPosFile>>>) {
    return {
      id: row.id,
      kind: row.kind as 'weights' | 'products',
      direction: row.direction as 'inbound' | 'outbound',
      businessDate: row.businessDate,
      status: row.status,
      rowCount: row.rowCount,
      createdAt: row.createdAt.toISOString(),
      downloadUrl: null,
      result: posFileResult(row),
    };
  }

  /** GET /v1/store/pos-files/{posFileId}: the organisation's own file, with its result. */
  async posFile(actor: StaffIdentity, posFileId: string) {
    return this.scoped(actor, async (tx, organisationId) => {
      const row = await repo.posFileById(tx, organisationId, posFileId);
      if (!row) throw new AppError('SYS-404', { message: 'no such file' });
      return this.posFileOut(row);
    });
  }

  /** pos.import_file: applies an uploaded file. Bad rows are reported; good rows still apply. */
  async processPosFile(posFileId: string) {
    await this.deps.db.withPlatformTx(async (tx) => {
      const file = await repo.lockPosFile(tx, posFileId);
      if (!file || file.status !== 'received') return;
      if (file.kind !== 'weights') {
        // Product files arrive with the POS framework (SKP-15).
        await repo.finishPosFile(tx, file.id, 'rejected', `kind ${file.kind} not handled yet`);
        return;
      }
      const text = (await readFile(join(this.deps.filesDir, file.storageKey))).toString('utf8');
      const table = readCsvTable(text, ['barcode', 'weight_grams']);
      const errors: string[] = [];
      const wanted: { line: number; barcode: string; weightGrams: number }[] = [];
      for (const { line, values } of table.records) {
        const barcode = values.barcode ?? '';
        const weight = Number(values.weight_grams);
        if (!isValidBarcode(barcode)) errors.push(`line ${line}: barcode is not a valid EAN/UPC`);
        else if (!Number.isInteger(weight) || weight < 1 || weight > MAX_WEIGHT_GRAMS)
          errors.push(
            `line ${line}: weight_grams must be a whole number from 1 to ${MAX_WEIGHT_GRAMS}`,
          );
        else wanted.push({ line, barcode, weightGrams: weight });
      }
      const found = await repo.productsByBarcode(
        tx,
        file.organisationId,
        wanted.map((w) => w.barcode),
      );
      const byBarcode = new Map(found.map((p) => [p.barcode, p.id]));
      const updates: { id: string; weightGrams: number }[] = [];
      for (const w of wanted) {
        const id = byBarcode.get(w.barcode);
        if (id === undefined) errors.push(`line ${w.line}: no product with barcode ${w.barcode}`);
        else updates.push({ id, weightGrams: w.weightGrams });
      }
      await repo.setWeights(tx, updates);
      const detail =
        errors.length === 0
          ? null
          : `${updates.length} applied, ${errors.length} rejected. ${errors.slice(0, 20).join('; ')}`;
      await repo.finishPosFile(
        tx,
        file.id,
        updates.length === 0 && errors.length > 0 ? 'rejected' : 'processed',
        detail,
      );
      if (updates.length > 0)
        await this.rebuild(tx, await repo.organisationBranchIds(tx, file.organisationId));
      this.deps.logger.info(
        {
          event: 'catalogue.weights_imported',
          pos_file_id: file.id,
          applied: updates.length,
          rejected: errors.length,
        },
        'weights file processed',
      );
    });
  }

  // ---- POS catalogue sync (PO-01, PO-02, PO-10) ----------------------------------------------------

  /** Branch codes as POS files name them. */
  branchCodes(tx: Tx, organisationId: string) {
    return repo.branchCodes(tx, organisationId);
  }

  /**
   * Apply products from the POS in the caller's transaction (the pos module's sync run). Rows that
   * fail come back with their line; good rows still apply. Affected snapshots rebuild (≤ 30 s).
   */
  async applyPosProducts(
    tx: Tx,
    input: {
      organisationId: string;
      items: Iterable<SyncInput>;
      source: 'pos_api' | 'pos_push' | 'pos_file';
      syncRunId: string;
      strictBarcode: boolean;
      allowedBranchIds?: ReadonlySet<string> | undefined;
    },
  ): Promise<{ seen: number; changed: number; errors: SyncError[]; branchIds: string[] }> {
    const now = this.now();
    const { organisationId } = input;
    const existing = await repo.productsForSync(tx, organisationId);
    const prices = await repo.branchProductsForSync(tx, organisationId);
    const mappings = await repo.departmentMappings(tx, organisationId);
    const branches = await repo.branchCodes(tx, organisationId);
    const plan = planSync(
      {
        products: existing,
        prices,
        mappings: new Map(mappings.map((m) => [m.posDepartment, m.categoryId])),
        branches: new Map(branches.map((b) => [b.code, b.id])),
      },
      input.items,
      {
        strictBarcode: input.strictBarcode,
        allowedBranchIds: input.allowedBranchIds,
        newId: () => uuidv7(now.getTime()),
      },
    );
    await repo.upsertSyncedProducts(tx, organisationId, plan.products, now);
    await repo.upsertBranchPrices(tx, organisationId, plan.prices, now);
    await repo.insertPriceHistory(
      tx,
      organisationId,
      plan.history,
      input.source,
      input.syncRunId,
      now,
    );
    // Product-level changes show in every branch; a rebuild with nothing new keeps the version.
    if (plan.seen > plan.errors.length)
      await this.rebuild(
        tx,
        branches.map((b) => b.id),
      );
    return {
      seen: plan.seen,
      changed: plan.changed,
      errors: plan.errors,
      branchIds: plan.branchIds,
    };
  }

  /**
   * TEMPORARY (staging-products.ts): add a product to every branch the caller works at, or change
   * one added this way before. It goes through the POS sync, then the usual product update.
   */
  async saveTestProduct(context: ActorContext, input: TestProduct) {
    const { actor } = context;
    this.requireCatalogueUpdate(actor);
    if (!isValidBarcode(input.barcode))
      throw invalid('barcode', 'invalid', 'not a valid EAN-8, UPC-A or EAN-13 barcode');
    const posProductId = `TEST-${input.barcode}`;
    const saved = await this.scoped(actor, async (tx, organisationId) => {
      const category = await repo.lockCategory(tx, input.categoryId);
      if (!category || category.organisationId !== organisationId)
        throw invalid('categoryId', 'not_found', 'no such category');
      const products = await repo.productsForSync(tx, organisationId);
      const taken = products.find(
        (p) => p.barcode === input.barcode && !p.deletedInPos && p.posProductId !== posProductId,
      );
      if (taken)
        throw invalid('barcode', 'in_use', 'the store already has this barcode', {
          productName: taken.name,
        });
      const own = await this.branchesOf(tx, actor, organisationId);
      const branches = (await repo.branchCodes(tx, organisationId)).filter((b) =>
        own.includes(b.id),
      );
      const result = await this.applyPosProducts(tx, {
        organisationId,
        items: branches.map((b) => ({
          row: null,
          product: {
            posProductId,
            barcode: input.barcode,
            name: input.name,
            department: null,
            branchCode: b.code,
            priceKobo: input.priceKobo,
            stockQty: null,
            active: true,
            variablePrice: false,
            soldByWeight: false,
          },
        })),
        source: 'pos_push',
        syncRunId: uuidv7(this.now().getTime()),
        strictBarcode: true,
      });
      const [problem] = result.errors;
      if (problem) throw invalid('product', 'invalid', problem.error);
      const product = (await repo.productsForSync(tx, organisationId)).find(
        (p) => p.posProductId === posProductId,
      );
      if (!product) throw new Error('test product vanished inside its transaction');
      await repo.dateBranchPrices(
        tx,
        product.id,
        new Date(this.now().getTime() + TEST_PRICE_LASTS_MS),
      );
      const row = await repo.lockProduct(tx, product.id);
      return { id: product.id, weightGrams: row?.weightGrams ?? null };
    });
    return this.updateProduct(context, saved.id, {
      categoryId: input.categoryId,
      weightGrams: input.weightGrams ?? saved.weightGrams ?? TEST_WEIGHT_GRAMS,
      reason: 'Test product added on staging',
    });
  }

  // ---- snapshots (SH-10, SH-11, SH-12) ------------------------------------------------------------

  /** catalogue.rebuild_snapshot: a new version only when the content changed. */
  async rebuildSnapshot(branchId: string): Promise<{ version: number; built: boolean }> {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const branch = await repo.branchForCatalogue(tx, branchId);
      if (!branch) throw new AppError('SYS-404', { message: 'no such branch' });
      const staleHours = await repo.staleHours(tx, branchId);
      // One connection per transaction: queries run one after another.
      const rows = await repo.snapshotRows(tx, branchId);
      const cats = await repo.snapshotCategories(tx, branch.organisationId, branchId);
      const latest = await repo.latestSnapshot(tx, branchId);
      const productsJson = rows.map((p) => ({
        id: p.id,
        barcode: p.barcode ?? '',
        name: p.name,
        priceKobo: p.priceKobo,
        categoryId: p.categoryId ?? '',
        status: catalogueStatus(
          readiness({
            ...p,
            categoryActive: p.categoryActive,
            priceStale: isPriceStale(p.priceSyncedAt, staleHours, now),
          }),
        ),
      }));
      const contentHash = createHash('sha256')
        .update(JSON.stringify({ categories: cats, products: productsJson }))
        .digest('hex')
        .slice(0, 16);
      if (latest?.etag.endsWith(`-${contentHash}"`))
        return { version: latest.version, built: false };

      const version = (latest?.version ?? 0) + 1;
      const payload: CatalogueJson = {
        branchId,
        version,
        generatedAt: now.toISOString(),
        categories: cats,
        products: productsJson,
      };
      await repo.insertSnapshot(tx, {
        branchId,
        organisationId: branch.organisationId,
        version,
        etag: `"${version}-${contentHash}"`,
        productCount: productsJson.length,
        payloadGzip: gzipSync(JSON.stringify(payload)),
        builtAt: now,
      });
      await repo.pruneSnapshots(tx, branchId, version - 2);
      this.deps.logger.info(
        {
          event: 'catalogue.snapshot_built',
          branch_id: branchId,
          version,
          products: productsJson.length,
        },
        'catalogue snapshot built',
      );
      return { version, built: true };
    });
  }

  /** The version a phone should hold after check-in; builds the first snapshot if needed. */
  async currentVersion(branchId: string): Promise<number> {
    const latest = await this.deps.db.withPlatformTx((tx) => repo.latestSnapshot(tx, branchId));
    if (latest) return latest.version;
    return (await this.rebuildSnapshot(branchId)).version;
  }

  /**
   * Live prices and scanner status for products in a cart (SH-14–16). The phone priced the cart
   * from its snapshot; this is the server's word. Products the branch does not sell are absent.
   */
  async quote(branchId: string, productIds: readonly string[]) {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const staleHours = await repo.staleHours(tx, branchId);
      const rows = await repo.quoteRows(tx, branchId, productIds);
      return rows.map((p) => ({
        productId: p.id,
        name: p.name,
        priceKobo: p.priceKobo,
        status: catalogueStatus(
          readiness({
            ...p,
            categoryActive: p.categoryId !== null && p.categoryActive,
            priceStale: isPriceStale(p.priceSyncedAt, staleHours, now),
          }),
        ),
      }));
    });
  }

  /** The POS's own ids for products, for sale postings (PO-03). Inside the caller's transaction. */
  async posProductIdsIn(tx: Tx, productIds: readonly string[]): Promise<Map<string, string>> {
    const rows = await repo.posProductIds(tx, productIds);
    return new Map(rows.map((r) => [r.id, r.posProductId]));
  }

  /**
   * Products for an order (PY-01, DM-02): the live price and status, plus what the order line
   * keeps from the time of sale (name, category, check level, weight). Products the branch does
   * not sell are absent; only `available` ones may be sold.
   */
  async saleLines(branchId: string, productIds: readonly string[]) {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const staleHours = await repo.staleHours(tx, branchId);
      const rows = await repo.saleRows(tx, branchId, productIds);
      return rows.map((p) => ({
        productId: p.id,
        barcode: p.barcode,
        name: p.name,
        categoryId: p.categoryId,
        categoryName: p.categoryName,
        checkLevel: p.checkLevel,
        extraChecks: p.extraChecks,
        weightGrams: p.weightGrams,
        priceKobo: p.priceKobo,
        status: catalogueStatus(
          readiness({
            ...p,
            categoryActive: p.categoryId !== null && p.categoryActive,
            priceStale: isPriceStale(p.priceSyncedAt, staleHours, now),
          }),
        ),
      }));
    });
  }

  /** GET /v1/branches/{id}/catalogue: 304 when the phone already has this version (SH-11). */
  async catalogue(
    branchId: string,
    request: { sinceVersion?: number | undefined; ifNoneMatch?: string | undefined },
  ): Promise<CatalogueResponse> {
    let latest = await this.deps.db.withPlatformTx((tx) => repo.latestSnapshot(tx, branchId));
    if (!latest) {
      await this.rebuildSnapshot(branchId);
      latest = await this.deps.db.withPlatformTx((tx) => repo.latestSnapshot(tx, branchId));
      if (!latest) throw new AppError('SYS-404', { message: 'no catalogue for this branch' });
    }
    const matches =
      request.ifNoneMatch
        ?.split(',')
        .map((t) => t.trim())
        .includes(latest.etag) === true || request.sinceVersion === latest.version;
    if (matches) return { notModified: true, etag: latest.etag, version: latest.version };
    return {
      notModified: false,
      etag: latest.etag,
      version: latest.version,
      gzip: latest.payloadGzip,
    };
  }

  /** For clients that do not accept gzip (rare: every target browser does). */
  static gunzip(buffer: Buffer): Buffer {
    return gunzipSync(buffer);
  }

  /** catalogue.stale_price_check (every 15 min): rebuild branches where prices just went stale. */
  async staleCheck(windowMinutes = 15): Promise<number> {
    const now = this.now();
    return this.deps.db.withPlatformTx(async (tx) => {
      const branchIds = await repo.branchesWithNewlyStalePrices(tx, now, windowMinutes);
      await this.rebuild(tx, branchIds);
      if (branchIds.length > 0)
        this.deps.logger.info(
          { event: 'catalogue.prices_stale', branches: branchIds.length },
          'stale prices',
        );
      return branchIds.length;
    });
  }

  // ---- standard categories (7.2): the super admin's list every store starts from -----------------

  /** GET /v1/admin/standard-categories. */
  async standardCategories() {
    return this.deps.db.withPlatformTx((tx) => repo.listStandardCategories(tx));
  }

  /**
   * PATCH /v1/admin/standard-categories/{id} (gap 99): rename, describe, change the check level, or
   * retire it (active false: no new products are put in it; products already in it keep it).
   * The key never changes. Audited.
   */
  async updateStandardCategory(
    context: { actor: StaffIdentity; ip: string },
    id: string,
    patch: {
      name?: string | undefined;
      description?: string | undefined;
      defaultCheckLevel?: 'standard' | 'extra' | undefined;
      active?: boolean | undefined;
    },
  ) {
    const set: Parameters<typeof repo.updateStandardCategory>[2] = {};
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (name.length < 2 || name.length > 60)
        throw new AppError('SYS-400', {
          message: 'name is 2–60 characters',
          details: { field: 'name' },
        });
      set.name = name;
    }
    if (patch.description !== undefined) set.description = patch.description.trim();
    if (patch.defaultCheckLevel !== undefined) set.defaultCheckLevel = patch.defaultCheckLevel;
    if (patch.active !== undefined) set.active = patch.active;
    if (Object.keys(set).length === 0)
      throw new AppError('SYS-400', { message: 'nothing to change' });
    return this.deps.db.withPlatformTx(async (tx) => {
      const before = await repo.lockStandardCategory(tx, id);
      if (!before) throw new AppError('SYS-404', { message: 'no such category' });
      const after = await repo.updateStandardCategory(tx, id, set);
      if (!after) throw new Error('category vanished');
      await repo.insertAudit(tx, {
        actorId: context.actor.id,
        actorRole: context.actor.role,
        organisationId: null,
        branchId: null,
        action: 'standard_category.update',
        targetType: 'standard_category',
        targetId: id,
        before: Object.fromEntries(
          Object.keys(set).map((k) => [k, before[k as keyof typeof before]]),
        ),
        after: set,
        reason: null,
        requestId: currentRequestId() ?? null,
        ipHash: this.deps.crypto.lookupKey('ip', context.ip),
      });
      return after;
    });
  }

  /** POST /v1/admin/standard-categories: a new one (the key is unique, 409). */
  async createStandardCategory(input: {
    key: string;
    name: string;
    description?: string | undefined;
    defaultCheckLevel: 'standard' | 'extra';
    active: boolean;
  }) {
    const key = input.key.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(key))
      throw new AppError('SYS-400', {
        message: 'key is 2–40 lower-case letters, digits or _',
        details: { field: 'key' },
      });
    const name = input.name.trim();
    if (name.length < 2 || name.length > 60)
      throw new AppError('SYS-400', {
        message: 'name is 2–60 characters',
        details: { field: 'name' },
      });
    const created = await this.deps.db.withPlatformTx((tx) =>
      repo.insertStandardCategory(tx, {
        key,
        name,
        description: input.description?.trim() ?? '',
        defaultCheckLevel: input.defaultCheckLevel,
        active: input.active,
      }),
    );
    if (!created) throw new AppError('SYS-409', { message: `a category with key ${key} exists` });
    return created;
  }
}
