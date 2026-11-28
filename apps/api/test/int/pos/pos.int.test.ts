// POS connector framework: API-mode pulls through mock_pos (PO-01, PO-02, PO-09, PO-10), file-mode
// product files through generic_csv (12.1), health, and the catalogue they feed.
import { gunzipSync } from 'node:zlib';

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { mockPosState } from '../../../src/integrations/pos/registry.ts';
import { PGBOSS_SCHEMA } from '../../../src/platform/queue.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const api = { org: '', lk: '', ik: '', drinks: '' };
const file = { org: '', lk: '', ik: '' };
let apiHo: Record<string, string>;
let fileHo: Record<string, string>;
let fileManager: Record<string, string>;
let checker: Record<string, string>;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

async function connect(org: string, connector: string, mode: 'api' | 'file', config: object) {
  await h.sql.query(
    `INSERT INTO pos_connections (organisation_id, connector_key, mode, config_enc, status)
     VALUES ($1, $2, $3, $4, 'live')`,
    [org, connector, mode, h.crypto.encrypt(JSON.stringify(config), `pos_connection:${org}`)],
  );
  await h.sql.query(
    `UPDATE organisations SET pos_mode = $2, pos_connector_key = $3 WHERE id = $1`,
    [org, mode, connector],
  );
}

async function addBranch(org: string, code: string) {
  return (
    await one<{ id: string }>(
      `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
       VALUES ($1, $2, $2, '1 Street', 'Area', 'live') RETURNING id`,
      [org, code],
    )
  ).id;
}

async function category(org: string, branches: string[], name: string, departments: string[]) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [org, name],
  );
  for (const b of branches)
    await h.sql.query(
      `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active, activated_at)
       VALUES ($1, $2, $3, true, now())`,
      [b, id, org],
    );
  for (const d of departments)
    await h.sql.query(
      `INSERT INTO pos_department_mappings (organisation_id, pos_department, category_id)
       VALUES ($1, $2, $3)`,
      [org, d, id],
    );
  return id;
}

async function product(org: string, posProductId: string) {
  return one<{
    id: string;
    name: string;
    category_id: string | null;
    deleted_in_pos: boolean;
    sold_through_skipa: boolean;
    weight_grams: number | null;
  }>(
    `SELECT id, name, category_id, deleted_in_pos, sold_through_skipa, weight_grams FROM products
      WHERE organisation_id = $1 AND pos_product_id = $2`,
    [org, posProductId],
  );
}

async function price(branchId: string, productId: string) {
  return one<{ price_kobo: string; stock_qty: number | null; price_synced_at: Date }>(
    `SELECT price_kobo, stock_qty, price_synced_at FROM branch_products
      WHERE branch_id = $1 AND product_id = $2`,
    [branchId, productId],
  );
}

async function history(productId: string) {
  const { rows } = await h.sql.query<{ price_kobo: string; source: string; branch_id: string }>(
    `SELECT price_kobo, source, branch_id FROM product_price_history WHERE product_id = $1
      ORDER BY recorded_at, id`,
    [productId],
  );
  return rows;
}

async function upload(
  headers: Record<string, string>,
  csv: string,
  kind?: string,
): Promise<ReturnType<IdentityHarness['post']>> {
  const boundary = 'skipaPosBoundary';
  const kindPart =
    kind === undefined
      ? ''
      : `--${boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\n${kind}\r\n`;
  return h.app.inject({
    method: 'POST',
    url: '/v1/store/pos/files',
    headers: { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload:
      kindPart +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="products.csv"\r\n` +
      `Content-Type: text/csv\r\n\r\n${csv}\r\n--${boundary}--\r\n`,
  });
}

function runOf(result: { skipped: true } | { skipped: false; syncRunId: string }): string {
  if (result.skipped) throw new Error('the pull was skipped');
  return result.syncRunId;
}

const HEADER = 'pos_product_id,barcode,name,department,branch_code,price_naira,stock_qty,active';

beforeAll(async () => {
  h = await identityHarness();

  const a = await staffFixture(h.sql, 'pos-api');
  api.org = a.org;
  api.lk = a.branch;
  api.ik = await addBranch(a.org, 'IK');
  await connect(a.org, 'mock_pos', 'api', { seedOrganisation: 'adunni' });
  api.drinks = await category(a.org, [api.lk, api.ik], 'Drinks', ['DRINKS']);
  apiHo = (await staffSession(h.sql, (await a.user('head_office_admin')).id)).headers;

  const f = await staffFixture(h.sql, 'pos-file');
  file.org = f.org;
  file.lk = f.branch;
  file.ik = await addBranch(f.org, 'IK');
  await connect(f.org, 'generic_csv', 'file', {});
  await category(f.org, [file.lk, file.ik], 'Groceries', ['GROCERY']);
  fileHo = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  fileManager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;
  checker = (await staffSession(h.sql, (await f.user('exit_checker')).id, 'store')).headers;
});

beforeEach(() => {
  mockPosState.reset();
});

describe('API mode: mock_pos pulls', () => {
  it('creates products in their mapped categories, with prices, stock and history', async () => {
    const result = await h.modules.pos.pullCatalogue(api.org);
    expect(result).toMatchObject({ skipped: false, ok: true, seen: 2 * 1_303, errors: [] });
    const malt = await product(api.org, 'FIX-1');
    expect(malt).toMatchObject({ name: 'Malt drink 33 cl', category_id: api.drinks });
    expect(await price(api.lk, malt.id)).toMatchObject({ price_kobo: '40000', stock_qty: 50 });
    expect(await history(malt.id)).toEqual([
      { price_kobo: '40000', source: 'pos_api', branch_id: expect.any(String) as string },
      { price_kobo: '40000', source: 'pos_api', branch_id: expect.any(String) as string },
    ]);
    // Departments without a mapping stay out of every category.
    const stout = await product(api.org, 'FIX-2');
    expect(stout.category_id).toBeNull();

    const run = await one<{ status: string; products_seen: number; kind: string }>(
      `SELECT status, products_seen, kind FROM pos_sync_runs WHERE id = $1`,
      [runOf(result)],
    );
    expect(run).toEqual({ status: 'succeeded', products_seen: 2 * 1_303, kind: 'catalogue_pull' });
    const conn = await one<{ last_success_at: Date | null; status: string }>(
      `SELECT last_success_at, status FROM pos_connections WHERE organisation_id = $1`,
      [api.org],
    );
    expect(conn.status).toBe('live');
    expect(conn.last_success_at).not.toBeNull();
    const jobs = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${PGBOSS_SCHEMA}.job
        WHERE name = 'catalogue.rebuild_snapshot' AND data->>'branchId' = ANY($1)`,
      [[api.lk, api.ik]],
    );
    expect(jobs.n).toBeGreaterThanOrEqual(2);
  });

  it('shows a POS price change in the shopper catalogue after the next pull (PO-02)', async () => {
    const malt = await product(api.org, 'FIX-1');
    mockPosState.setPrice('FIX-1', 'LK', 45_000);
    const result = await h.modules.pos.pullCatalogue(api.org);
    expect(result).toMatchObject({ ok: true, changed: 1 });
    expect(await price(api.lk, malt.id)).toMatchObject({ price_kobo: '45000' });
    expect(await price(api.ik, malt.id)).toMatchObject({ price_kobo: '40000' });
    const changes = await history(malt.id);
    expect(changes.at(-1)).toEqual({ price_kobo: '45000', source: 'pos_api', branch_id: api.lk });

    // New POS products have no weight until the store adds one (CT-07): never sellable before.
    await h.modules.catalogue.rebuildSnapshot(api.lk);
    const device0 = await h.device();
    const before = await h.get(`/v1/branches/${api.lk}/catalogue`, { 'x-skipa-device': device0 });
    expect(
      before
        .json<{ products: { barcode: string; status: string }[] }>()
        .products.find((p) => p.barcode === '6156000231187')?.status,
    ).toBe('not_ready');
    await h.sql.query(
      `UPDATE products SET weight_grams = 360, weight_source = 'store' WHERE id = $1`,
      [malt.id],
    );
    await h.modules.catalogue.rebuildSnapshot(api.lk);
    const device = await h.device();
    const res = await h.get(`/v1/branches/${api.lk}/catalogue`, {
      'x-skipa-device': device,
      'accept-encoding': 'gzip',
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(gunzipSync(res.rawPayload).toString('utf8')) as {
      products: { barcode: string; priceKobo: number; status: string }[];
    };
    expect(body.products.find((p) => p.barcode === '6156000231187')).toMatchObject({
      priceKobo: 45_000,
      status: 'available',
    });
  });

  it('changes nothing on an identical pull, but marks every price fresh again (12.4)', async () => {
    mockPosState.setPrice('FIX-1', 'LK', 45_000);
    const malt = await product(api.org, 'FIX-1');
    await h.sql.query(
      `UPDATE branch_products SET price_synced_at = now() - interval '30 hours'
        WHERE branch_id = $1 AND product_id = $2`,
      [api.lk, malt.id],
    );
    const before = (await history(malt.id)).length;
    const result = await h.modules.pos.pullCatalogue(api.org);
    expect(result).toMatchObject({ ok: true, changed: 0 });
    expect(await history(malt.id)).toHaveLength(before);
    const fresh = await price(api.lk, malt.id);
    expect(Date.now() - fresh.price_synced_at.getTime()).toBeLessThan(60_000);
  });

  it("syncs till-only products and never overwrites the store's own fields (PO-10, CT-04)", async () => {
    const oil = await product(api.org, 'FIX-3');
    await h.sql.query(
      `UPDATE products SET sold_through_skipa = false, weight_grams = 910, weight_source = 'store'
        WHERE id = $1`,
      [oil.id],
    );
    mockPosState.setPrice('FIX-3', 'LK', 330_000);
    await h.modules.pos.pullCatalogue(api.org);
    expect(await product(api.org, 'FIX-3')).toMatchObject({
      sold_through_skipa: false,
      weight_grams: 910,
    });
    expect(await price(api.lk, oil.id)).toMatchObject({ price_kobo: '330000' });
  });

  it('marks products removed in the POS, and brings them back', async () => {
    mockPosState.deactivate('FIX-2');
    await h.modules.pos.pullCatalogue(api.org);
    expect((await product(api.org, 'FIX-2')).deleted_in_pos).toBe(true);
    mockPosState.reset();
    await h.modules.pos.pullCatalogue(api.org);
    expect((await product(api.org, 'FIX-2')).deleted_in_pos).toBe(false);
  });

  it('records a 2-hour outage as failures, then recovers with no duplicates (PO-09)', async () => {
    const malt = await product(api.org, 'FIX-1');
    const before = (await history(malt.id)).length;
    mockPosState.failUntil(new Date(h.clock.now().getTime() + 2 * 3_600_000));
    mockPosState.setPrice('FIX-1', 'LK', 46_000);
    const failed = await h.modules.pos.pullCatalogue(api.org);
    expect(failed).toMatchObject({ ok: false });
    const run = await one<{ status: string; error_code: string }>(
      `SELECT status, error_code FROM pos_sync_runs WHERE id = $1`,
      [runOf(failed)],
    );
    expect(run).toEqual({ status: 'failed', error_code: 'POS-002' });
    expect(h.logs.some((l) => l.event === 'pos.pull_failed' && l.code === 'POS-002')).toBe(true);

    const health = await h.get('/v1/store/pos/health', apiHo);
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({
      mode: 'api',
      connector: 'mock_pos',
      status: 'failing',
      failures24h: 1,
      pendingPostings: 0,
    });

    h.clock.advance(2 * 3_600_000 + 1_000);
    const recovered = await h.modules.pos.pullCatalogue(api.org);
    expect(recovered).toMatchObject({ ok: true, changed: 1 });
    expect((await history(malt.id)).length).toBe(before + 1);
    expect((await h.get('/v1/store/pos/health', apiHo)).json()).toMatchObject({ status: 'live' });
  });

  it('schedules one pull per API-mode organisation, never for file mode', async () => {
    await h.modules.pos.schedulePulls();
    const { rows } = await h.sql.query<{ org: string }>(
      `SELECT data->>'organisationId' AS org FROM ${PGBOSS_SCHEMA}.job
        WHERE name = 'pos.pull_catalogue'`,
    );
    const orgs = rows.map((r) => r.org);
    expect(orgs).toContain(api.org);
    expect(orgs).not.toContain(file.org);
  });

  it('refuses product files from an API-mode store', async () => {
    const res = await upload(apiHo, `${HEADER}\nP-1,,A,,LK,10,1,true`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { details: { reason: 'not_file_mode' } } });
  });
});

describe('file mode: generic_csv product files', () => {
  const csv = [
    HEADER,
    'G-1,4006381333931,Rice 5 kg,GROCERY,LK,"12,500.00",20,true',
    'G-1,4006381333931,Rice 5 kg,GROCERY,IK,12600,15,true',
    'G-2,4006381333932,Beans 1 kg,GROCERY,LK,2000,5,true',
    'G-3,,Garden hose,GARDEN,LK,abc,1,true',
    'G-4,73513537,Soap,,LK,350.50,,yes',
  ].join('\n');

  it('accepts a file (202), imports it in the background and reports bad lines', async () => {
    const res = await upload(fileHo, csv);
    expect(res.statusCode).toBe(202);
    const posFile = res.json<{ id: string; kind: string; status: string; rowCount: number }>();
    expect(posFile).toMatchObject({ kind: 'products', status: 'received', rowCount: 5 });
    const job = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${PGBOSS_SCHEMA}.job
        WHERE name = 'pos.import_file' AND data->>'posFileId' = $1`,
      [posFile.id],
    );
    expect(job.n).toBe(1);

    await h.modules.pos.processFile(posFile.id);
    const stored = await one<{ status: string; error_detail: string }>(
      `SELECT status, error_detail FROM pos_files WHERE id = $1`,
      [posFile.id],
    );
    expect(stored.status).toBe('processed');
    expect(stored.error_detail).toBe(
      '3 applied, 2 rejected. line 4: barcode check digit is wrong; ' +
        'line 5: price_naira is not an amount like 1250.50',
    );
    const rice = await product(file.org, 'G-1');
    expect(rice.category_id).not.toBeNull();
    expect(await price(file.lk, rice.id)).toMatchObject({ price_kobo: '1250000', stock_qty: 20 });
    expect(await price(file.ik, rice.id)).toMatchObject({ price_kobo: '1260000', stock_qty: 15 });
    expect((await history(rice.id)).map((r) => r.source)).toEqual(['pos_file', 'pos_file']);
    const soap = await product(file.org, 'G-4');
    expect(soap.category_id).toBeNull();
    expect(await price(file.lk, soap.id)).toMatchObject({ price_kobo: '35050', stock_qty: null });

    const run = await one<{ kind: string; status: string; error_code: string }>(
      `SELECT kind, status, error_code FROM pos_sync_runs
        WHERE organisation_id = $1 ORDER BY started_at DESC LIMIT 1`,
      [file.org],
    );
    expect(run).toEqual({ kind: 'file_import', status: 'succeeded', error_code: 'POS-004' });

    const audit = await one<{ action: string; after: { rowCount: number } }>(
      `SELECT action, after FROM audit.audit_log WHERE target_id = $1`,
      [posFile.id],
    );
    expect(audit).toEqual({
      action: 'pos.product_file_upload',
      after: { rowCount: 5, branchCodes: ['IK', 'LK'] },
    });

    // The same file again is the same import.
    const again = await upload(fileHo, csv);
    expect(again.statusCode).toBe(202);
    expect(again.json<{ id: string }>().id).toBe(posFile.id);

    const list = await h.get('/v1/store/pos/files', fileHo);
    expect(list.statusCode).toBe(200);
    expect(list.json<{ id: string; status: string }[]>()[0]).toMatchObject({
      id: posFile.id,
      status: 'processed',
    });
  });

  it('rejects a file where no row applies', async () => {
    const res = await upload(fileHo, `${HEADER}\nX-1,,Thing,,LK,0,1,true`);
    const posFile = res.json<{ id: string }>();
    await h.modules.pos.processFile(posFile.id);
    const stored = await one<{ status: string; error_detail: string }>(
      `SELECT status, error_detail FROM pos_files WHERE id = $1`,
      [posFile.id],
    );
    expect(stored).toEqual({
      status: 'rejected',
      error_detail: '0 applied, 1 rejected. line 2: price is zero',
    });
  });

  it('lets a manager send prices only for their own branches, and shows them their files', async () => {
    const theirs = await upload(fileManager, `${HEADER}\nM-1,,Salt,GROCERY,LK,300,4,true`);
    expect(theirs.statusCode).toBe(202);
    const other = await upload(fileManager, `${HEADER}\nM-1,,Salt,GROCERY,IK,300,4,true`);
    expect(other.statusCode).toBe(400);
    expect(other.json()).toMatchObject({
      error: { details: { reason: 'branch_not_assigned', branchCodes: ['IK'] } },
    });
    const files = (await h.get('/v1/store/pos/files', fileManager)).json<{ id: string }[]>();
    expect(files.map((f) => f.id)).toContain(theirs.json<{ id: string }>().id);
  });

  it('refuses unknown branches, bad headers, empty files, other kinds and other roles', async () => {
    const unknown = await upload(fileHo, `${HEADER}\nU-1,,Salt,,ZZ,300,4,true`);
    expect(unknown.json()).toMatchObject({ error: { details: { reason: 'unknown_branch' } } });
    const header = await upload(fileHo, 'barcode,price\n1,2');
    expect(header.json()).toMatchObject({ error: { details: { reason: 'bad_header' } } });
    const empty = await upload(fileHo, HEADER);
    expect(empty.json()).toMatchObject({ error: { details: { reason: 'empty' } } });
    const weights = await upload(fileHo, 'barcode,weight_grams\n4006381333931,500', 'weights');
    expect(weights.statusCode).toBe(400);
    expect(weights.json()).toMatchObject({ error: { details: { field: 'kind' } } });
    const exit = await upload(checker, `${HEADER}\nU-1,,Salt,,LK,300,4,true`);
    expect(exit.statusCode).toBe(403);
    expect((await h.get('/v1/store/pos/health', checker)).statusCode).toBe(403);
  });

  it('reports file-mode health; a fully rejected file counts as a failure', async () => {
    const res = await h.get('/v1/store/pos/health', fileHo);
    expect(res.json()).toMatchObject({
      mode: 'file',
      connector: 'generic_csv',
      status: 'live',
      failures24h: 1,
    });
  });
});
