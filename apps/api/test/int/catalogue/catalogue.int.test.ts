// Catalogue: snapshots with ETag/304 (SH-10–12), categories and check levels (CT-01–03, CT-06,
// CT-09), product settings (CT-04, CT-05), weights import (CT-07), scope.
import { randomInt } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { CatalogueSchema } from '@skipa/contracts/schemas';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PGBOSS_SCHEMA } from '../../../src/platform/queue.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
let ho: Record<string, string>;
let manager: Record<string, string>;
let device: string;
const cat: Record<'drinks' | 'alcohol' | 'snacks', string> = {
  drinks: '',
  alcohol: '',
  snacks: '',
};
const prod: Record<string, string> = {};

/** A valid EAN-13 with a random body. */
function ean13(): string {
  const body = `615${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

async function one(sql: string, params: unknown[]) {
  const { rows } = await h.sql.query<{ id: string }>(sql, params);
  return rows[0]?.id ?? '';
}

async function category(name: string, level: 'standard' | 'extra', active: boolean) {
  const id = await one(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'standard', $2, $3, $3) RETURNING id`,
    [fx.org, name, level],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active, activated_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $4 THEN now() END)`,
    [fx.branch, id, fx.org, active],
  );
  return id;
}

async function product(
  key: string,
  options: {
    category: string;
    barcode?: string | null;
    weightGrams?: number | null;
    soldThroughSkipa?: boolean;
    priceKobo?: number;
    syncedHoursAgo?: number;
    stock?: number;
  },
) {
  const id = await one(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, pos_department, category_id,
       weight_grams, weight_source, sold_through_skipa)
     VALUES ($1, $2, $3, $4, 'DRINKS', $5, $6, CASE WHEN $6::int IS NULL THEN NULL ELSE 'store' END, $7)
     RETURNING id`,
    [
      fx.org,
      `POS-${key}`,
      options.barcode === undefined ? ean13() : options.barcode,
      `Product ${key}`,
      options.category,
      options.weightGrams === undefined ? 350 : options.weightGrams,
      options.soldThroughSkipa ?? true,
    ],
  );
  await h.sql.query(
    `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty, price_synced_at)
     VALUES ($1, $2, $3, $4, $5, now() - make_interval(hours => $6))`,
    [
      fx.branch,
      id,
      fx.org,
      options.priceKobo ?? 40_000,
      options.stock ?? 20,
      options.syncedHoursAgo ?? 1,
    ],
  );
  prod[key] = id;
  return id;
}

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, 'Cat');
  ho = (await staffSession(h.sql, (await fx.user('head_office_admin')).id)).headers;
  manager = (await staffSession(h.sql, (await fx.user('store_manager')).id)).headers;
  device = await h.device();
  cat.drinks = await category('Drinks', 'standard', true);
  cat.alcohol = await category('Alcoholic drinks', 'extra', false);
  cat.snacks = await category('Snacks', 'standard', true);
  await product('malt', { category: cat.drinks });
  await product('stout', { category: cat.alcohol, priceKobo: 120_000 });
  await product('oil', { category: cat.drinks, soldThroughSkipa: false });
  await product('crisps', { category: cat.snacks, weightGrams: null });
  await product('juice', { category: cat.drinks, syncedHoursAgo: 30 });
  await product('nocode', { category: cat.drinks, barcode: null });
  await product('wine', { category: cat.alcohol, stock: 0 });
});

beforeEach(async () => {
  await h.sql.query(`DELETE FROM ${PGBOSS_SCHEMA}.job WHERE name = 'catalogue.rebuild_snapshot'`);
});

const shopper = () => ({ 'x-skipa-device': device, 'accept-encoding': 'gzip' });

async function getCatalogue(headers: Record<string, string> = {}, query = '') {
  return h.app.inject({
    method: 'GET',
    url: `/v1/branches/${fx.branch}/catalogue${query}`,
    headers: { 'x-skipa-client': 'shopper/1.0.0', ...shopper(), ...headers },
  });
}

function body(res: { rawPayload: Buffer; headers: Record<string, unknown> }) {
  const raw =
    res.headers['content-encoding'] === 'gzip' ? gunzipSync(res.rawPayload) : res.rawPayload;
  return CatalogueSchema.parse(JSON.parse(raw.toString('utf8')));
}

async function rebuildJobs() {
  const { rows } = await h.sql.query<{ singleton_key: string }>(
    `SELECT singleton_key FROM ${PGBOSS_SCHEMA}.job WHERE name = 'catalogue.rebuild_snapshot'`,
  );
  return rows.map((r) => r.singleton_key);
}

describe('catalogue snapshot (SH-10, SH-11, SH-12)', () => {
  it('ac-SH-11: serves the gzipped snapshot with a strong ETag, then 304 when unchanged', async () => {
    const first = await getCatalogue();
    expect(first.statusCode).toBe(200);
    expect(first.headers['content-encoding']).toBe('gzip');
    expect(first.headers['cache-control']).toBe('private, max-age=0, must-revalidate');
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^"\d+-[0-9a-f]{16}"$/);
    const catalogue = body(first);

    const byEtag = await getCatalogue({ 'if-none-match': etag });
    expect(byEtag.statusCode).toBe(304);
    expect(byEtag.rawPayload.length).toBe(0);
    const byVersion = await getCatalogue({}, `?sinceVersion=${catalogue.version}`);
    expect(byVersion.statusCode).toBe(304);
  });

  it('ac-SH-12: gives each product the status the scanner shows', async () => {
    const catalogue = body(await getCatalogue());
    const status = (key: string) => catalogue.products.find((p) => p.id === prod[key])?.status;
    expect(status('malt')).toBe('available');
    expect(status('stout')).toBe('category_off');
    expect(status('oil')).toBe('till_only');
    expect(status('crisps')).toBe('not_ready');
    expect(status('juice')).toBe('price_updating');
    // No barcode: nothing to scan, so not in the snapshot.
    expect(status('nocode')).toBeUndefined();
    expect(catalogue.categories).toEqual(
      expect.arrayContaining([{ id: cat.alcohol, name: 'Alcoholic drinks', active: false }]),
    );
    expect(catalogue.products.find((p) => p.id === prod.stout)?.priceKobo).toBe(120_000);
  });

  it('builds a new version only when the content changes', async () => {
    const before = await h.modules.catalogue.rebuildSnapshot(fx.branch);
    expect(before.built).toBe(false);
    await h.sql.query(`UPDATE branch_products SET price_kobo = 45000 WHERE product_id = $1`, [
      prod.malt,
    ]);
    const after = await h.modules.catalogue.rebuildSnapshot(fx.branch);
    expect(after).toEqual({ version: before.version + 1, built: true });
    const res = await getCatalogue({}, `?sinceVersion=${before.version}`);
    expect(res.statusCode).toBe(200);
    expect(body(res).products.find((p) => p.id === prod.malt)?.priceKobo).toBe(45_000);
  });

  it('serves plain JSON to a client that does not accept gzip', async () => {
    const res = await getCatalogue({ 'accept-encoding': 'identity' });
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(body(res).branchId).toBe(fx.branch);
  });

  it('needs a device token or shopper session', async () => {
    const res = await h.app.inject({ method: 'GET', url: `/v1/branches/${fx.branch}/catalogue` });
    expect(res.statusCode).toBe(401);
  });

  it('the stale price check rebuilds branches whose prices just went stale (12.4)', async () => {
    await h.sql.query(
      `UPDATE branch_products SET price_synced_at = now() - interval '24 hours 5 minutes' WHERE product_id = $1`,
      [prod.malt],
    );
    expect(await h.modules.catalogue.staleCheck()).toBeGreaterThanOrEqual(1);
    expect(await rebuildJobs()).toContain(fx.branch);
    await h.sql.query(`UPDATE branch_products SET price_synced_at = now() WHERE product_id = $1`, [
      prod.malt,
    ]);
  });
});

describe('categories (CT-01, CT-02, CT-03, CT-06, CT-09)', () => {
  it('ac-CT-06: lists categories with branch switches and readiness counts', async () => {
    const res = await h.get('/v1/store/categories', manager);
    expect(res.statusCode).toBe(200);
    const list = res.json<
      {
        id: string;
        branches: { branchId: string; active: boolean }[];
        readiness: Record<string, number>;
      }[]
    >();
    const drinks = list.find((c) => c.id === cat.drinks);
    expect(drinks?.branches).toEqual([
      expect.objectContaining({ branchId: fx.branch, active: true }),
    ]);
    expect(drinks?.readiness).toMatchObject({ ready: 2, tillOnly: 1, missingBarcode: 1 });
    expect(list.find((c) => c.id === cat.snacks)?.readiness).toMatchObject({ missingWeight: 1 });
    expect(list.find((c) => c.id === cat.alcohol)?.readiness).toMatchObject({ outOfStock: 1 });
    // Every product falls in one bucket, so the buckets add up to the total.
    for (const c of list) {
      const r = c.readiness;
      expect(r.total).toBe(
        (r.ready ?? 0) +
          (r.missingWeight ?? 0) +
          (r.missingBarcode ?? 0) +
          (r.tillOnly ?? 0) +
          (r.variablePrice ?? 0) +
          (r.soldByWeight ?? 0),
      );
    }
    expect(drinks?.readiness.total).toBeGreaterThanOrEqual(4);
  });

  it('CT-08: says where a loss baseline is already recorded', async () => {
    await h.sql.query(
      `INSERT INTO loss_baselines (organisation_id, branch_id, category_id, period_start, period_end,
         sales_kobo, loss_kobo)
       VALUES ($1, $2, $3, '2026-10-01', '2026-10-31', 1000000, 20000)`,
      [fx.org, fx.branch, cat.drinks],
    );
    const list = (await h.get('/v1/store/categories', manager)).json<
      { id: string; branches: { branchId: string; hasBaseline: boolean }[] }[]
    >();
    expect(list.find((c) => c.id === cat.drinks)?.branches[0]?.hasBaseline).toBe(true);
    expect(list.find((c) => c.id === cat.snacks)?.branches[0]?.hasBaseline).toBe(false);
  });

  it('ac-CT-03: a custom category with an alcoholic drink is extra checks and cannot be lowered', async () => {
    const lowered = await h.post(
      '/v1/store/categories',
      { name: 'Party pack', checkLevel: 'standard', productIds: [prod.malt, prod.stout] },
      ho,
    );
    expect(lowered.json()).toMatchObject({
      error: {
        code: 'SYS-400',
        details: { field: 'checkLevel', reason: 'below_floor', floor: 'extra' },
      },
    });
    const created = await h.post(
      '/v1/store/categories',
      { name: 'Party pack', productIds: [prod.malt, prod.stout] },
      ho,
    );
    expect(created.statusCode).toBe(201);
    const party = created.json<{
      id: string;
      kind: string;
      checkLevel: string;
      checkLevelFloor: string;
    }>();
    expect(party).toMatchObject({ kind: 'custom', checkLevel: 'extra', checkLevelFloor: 'extra' });
    const lower = await h.app.inject({
      method: 'PATCH',
      url: `/v1/store/categories/${party.id}`,
      headers: ho,
      payload: { checkLevel: 'standard' },
    });
    expect(lower.json()).toMatchObject({ error: { details: { reason: 'below_floor' } } });
    // Moving the products back keeps the floor: it never goes down.
    await h.app.inject({
      method: 'PATCH',
      url: `/v1/store/categories/${cat.drinks}`,
      headers: ho,
      payload: { addProductIds: [prod.malt] },
    });
    const { rows } = await h.sql.query(`SELECT check_level_floor FROM categories WHERE id = $1`, [
      party.id,
    ]);
    expect(rows).toEqual([{ check_level_floor: 'extra' }]);
    // The ordinary product went back without dragging Drinks up; the alcoholic one keeps extra
    // checks as its own flag wherever it goes next.
    const moved = await h.sql.query(
      `SELECT p.id, p.category_id, p.extra_checks, c.check_level_floor FROM products p
       JOIN categories c ON c.id = p.category_id WHERE p.id = ANY($1) ORDER BY p.name`,
      [[prod.malt, prod.stout]],
    );
    expect(moved.rows).toEqual([
      {
        id: prod.malt,
        category_id: cat.drinks,
        extra_checks: false,
        check_level_floor: 'standard',
      },
      { id: prod.stout, category_id: party.id, extra_checks: true, check_level_floor: 'extra' },
    ]);
    await h.app.inject({
      method: 'PATCH',
      url: `/v1/store/categories/${cat.alcohol}`,
      headers: ho,
      payload: { addProductIds: [prod.stout] },
    });
  });

  it('a new custom category of ordinary products is standard and can map POS departments', async () => {
    const res = await h.post(
      '/v1/store/categories',
      { name: 'Breakfast', posDepartments: ['CEREAL'] },
      ho,
    );
    expect(res.json()).toMatchObject({ checkLevel: 'standard', checkLevelFloor: 'standard' });
    const { rows } = await h.sql.query(
      `SELECT category_id FROM pos_department_mappings WHERE organisation_id = $1 AND pos_department = 'CEREAL'`,
      [fx.org],
    );
    expect(rows).toEqual([{ category_id: res.json<{ id: string }>().id }]);
    const dup = await h.post('/v1/store/categories', { name: 'breakfast' }, ho);
    expect(dup.json()).toMatchObject({ error: { details: { reason: 'already_exists' } } });
  });

  it('ac-CT-01: switching a category at a branch is logged and rebuilds that branch', async () => {
    const res = await h.app.inject({
      method: 'PUT',
      url: `/v1/store/branches/${fx.branch}/categories/${cat.snacks}`,
      headers: ho,
      payload: { active: false, reason: 'Recount this week' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ branches: [{ branchId: fx.branch, active: false }] });
    expect(await rebuildJobs()).toEqual([fx.branch]);
    const audit = await h.sql.query(
      `SELECT action, reason FROM audit.audit_log WHERE target_id = $1 AND action LIKE 'category.switch%'`,
      [cat.snacks],
    );
    expect(audit.rows).toEqual([{ action: 'category.switch_off', reason: 'Recount this week' }]);
    await h.app.inject({
      method: 'PUT',
      url: `/v1/store/branches/${fx.branch}/categories/${cat.snacks}`,
      headers: ho,
      payload: { active: true, reason: 'Recount done' },
    });
  });

  it('managers can read the catalogue setup but not change it (AD §6.3)', async () => {
    const res = await h.post('/v1/store/categories', { name: 'Nope' }, manager);
    expect(res.json()).toMatchObject({ error: { code: 'AUTH-005' } });
  });
});

describe('products (CT-04, CT-05)', () => {
  const patch = (id: string, payload: object, headers = ho) =>
    h.app.inject({ method: 'PATCH', url: `/v1/store/products/${id}`, headers, payload });

  it('ac-CT-04: a till-only product is never sellable and the change is logged', async () => {
    const res = await patch(prod.malt ?? '', {
      soldThroughSkipa: false,
      reason: 'Fragile packaging',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ soldThroughSkipa: false, readiness: 'till_only' });
    expect(await rebuildJobs()).toEqual([fx.branch]);
    const back = await patch(prod.malt ?? '', { soldThroughSkipa: true, reason: 'Repacked' });
    expect(back.json()).toMatchObject({ readiness: 'ready' });
  });

  it('marking a product extra checks raises its category to extra (CT-03)', async () => {
    const res = await patch(prod.crisps ?? '', {
      extraChecks: true,
      weightGrams: 120,
      reason: 'Often missed',
    });
    expect(res.json()).toMatchObject({ extraChecks: true, weightGrams: 120, readiness: 'ready' });
    const { rows } = await h.sql.query(
      `SELECT check_level, check_level_floor FROM categories WHERE id = $1`,
      [cat.snacks],
    );
    expect(rows).toEqual([{ check_level: 'extra', check_level_floor: 'extra' }]);
  });

  it('needs a reason', async () => {
    const res = await patch(prod.malt ?? '', { extraChecks: false, reason: '' });
    expect(res.statusCode).toBe(400);
  });

  it('lists products with readiness, search, filter and cursor pages', async () => {
    const all = await h.get('/v1/store/products', manager);
    const page = all.json<{
      data: { id: string; readiness: string; branchPrices: unknown[] }[];
      nextCursor: string | null;
    }>();
    expect(page.data.map((p) => p.id)).toEqual(expect.arrayContaining([prod.malt, prod.nocode]));
    expect(page.nextCursor).toBeNull();
    expect(page.data.find((p) => p.id === prod.juice)?.readiness).toBe('price_stale');
    const noBarcode = await h.get('/v1/store/products?readiness=missing_barcode', manager);
    expect(noBarcode.json<{ data: { id: string }[] }>().data.map((p) => p.id)).toEqual([
      prod.nocode,
    ]);
    const several = await h.get(
      '/v1/store/products?readiness=missing_barcode,missing_weight',
      manager,
    );
    const severalIds = several.json<{ data: { id: string }[] }>().data.map((p) => p.id);
    expect(severalIds).toContain(prod.nocode);
    const notReady = (await h.get('/v1/store/products?readiness=not_ready', manager)).json<{
      data: { id: string; readiness: string }[];
    }>().data;
    expect(notReady.map((p) => p.id)).toEqual(expect.arrayContaining(severalIds));
    expect(
      notReady.every((p) =>
        ['missing_barcode', 'missing_weight', 'sold_by_weight', 'variable_price'].includes(
          p.readiness,
        ),
      ),
    ).toBe(true);
    const search = await h.get('/v1/store/products?q=stout', manager);
    expect(search.json<{ data: { id: string }[] }>().data.map((p) => p.id)).toEqual([prod.stout]);
  });
});

describe('weights import (CT-07)', () => {
  function upload(csv: string, headers = ho) {
    const boundary = 'skipaTestBoundary';
    const payload = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="weights.csv"\r\n` +
        `Content-Type: text/csv\r\n\r\n${csv}\r\n--${boundary}--\r\n`,
    );
    return h.app.inject({
      method: 'POST',
      url: '/v1/store/products/weights-import',
      headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
  }

  it('ac-CT-07: imports weights by barcode and reports bad rows', async () => {
    const bare = ean13();
    const id = await product('bare', { category: cat.drinks, barcode: bare, weightGrams: null });
    const csv = `barcode,weight_grams\n${bare},500\n1234,10\n${ean13()},20\n${bare.slice(0, 12)}0,abc\n`;
    const res = await upload(csv);
    expect(res.statusCode).toBe(202);
    const file = res.json<{ id: string; kind: string; status: string; rowCount: number }>();
    expect(file).toMatchObject({ kind: 'weights', status: 'received', rowCount: 4 });

    // The same bytes again are the same import.
    expect((await upload(csv)).json<{ id: string }>().id).toBe(file.id);

    await h.modules.catalogue.processPosFile(file.id);
    const { rows } = await h.sql.query(
      `SELECT weight_grams, weight_source FROM products WHERE id = $1`,
      [id],
    );
    expect(rows).toEqual([{ weight_grams: 500, weight_source: 'import' }]);
    const status = await h.sql.query<{ status: string; error_detail: string }>(
      `SELECT status, error_detail FROM pos_files WHERE id = $1`,
      [file.id],
    );
    expect(status.rows[0]?.status).toBe('processed');
    expect(status.rows[0]?.error_detail).toMatch(
      /^1 applied, 3 rejected\. line 3: barcode is not a valid/,
    );

    // The dashboard reads the outcome back.
    const read = await h.get(`/v1/store/pos-files/${file.id}`, ho);
    expect(read.statusCode).toBe(200);
    const result = read.json<{
      status: string;
      result: { applied: number; rejected: number; errors: string[] };
    }>();
    expect(result.status).toBe('processed');
    expect(result.result).toMatchObject({ applied: 1, rejected: 3 });
    expect(result.result.errors).toHaveLength(3);
    expect(result.result.errors[0]).toMatch(/^line 3: /);
  });

  it('refuses a file without the right columns, and non-multipart bodies', async () => {
    const res = await upload('ean,grams\n1,2\n');
    expect(res.json()).toMatchObject({
      error: { details: { field: 'file', reason: 'bad_header' } },
    });
    const json = await h.post('/v1/store/products/weights-import', { file: 'x' }, ho);
    expect(json.statusCode).toBe(400);
  });
});

describe('scope (RB-01, DM-04)', () => {
  it('another organisation sees none of these categories or products', async () => {
    const rival = await staffFixture(h.sql, 'RivalCat');
    const rivalHo = (await staffSession(h.sql, (await rival.user('head_office_admin')).id)).headers;
    expect((await h.get('/v1/store/categories', rivalHo)).json()).toEqual([]);
    expect((await h.get('/v1/store/products', rivalHo)).json()).toEqual({
      data: [],
      nextCursor: null,
    });
    const res = await h.app.inject({
      method: 'PATCH',
      url: `/v1/store/products/${prod.malt ?? ''}`,
      headers: rivalHo,
      payload: { extraChecks: true, reason: 'hostile' },
    });
    expect(res.statusCode).toBe(404);
    const { rows } = await h.sql.query<{ id: string }>(
      `SELECT id FROM pos_files WHERE organisation_id = $1 LIMIT 1`,
      [fx.org],
    );
    const file = rows[0]?.id ?? '';
    expect((await h.get(`/v1/store/pos-files/${file}`, rivalHo)).statusCode).toBe(404);
  });
});
