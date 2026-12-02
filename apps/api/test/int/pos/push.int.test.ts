// POS pushes (PO-02, AD §6.7): POST /v1/webhooks/pos/{connectorKey}/{organisationId}. mock_pos
// signs pushes with the organisation's own secret; a verified push is applied like a pull that only
// names what changed, and anything we cannot verify changes nothing.
import { randomBytes } from 'node:crypto';

import type { PosProduct } from '@skipa/domain/pos';
import { beforeAll, describe, expect, it } from 'vitest';

import { signMockPush } from '../../../src/integrations/pos/mock-pos/connector.ts';
import { identityHarness, staffFixture, type IdentityHarness } from '../identity/harness.ts';

let h: IdentityHarness;
const SECRET = randomBytes(24).toString('hex');
const store = { org: '', lk: '', drinks: '' };
const other = { org: '' };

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

async function category(org: string, branch: string, name: string, departments: string[]) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [org, name],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active, activated_at)
     VALUES ($1, $2, $3, true, now())`,
    [branch, id, org],
  );
  for (const d of departments)
    await h.sql.query(
      `INSERT INTO pos_department_mappings (organisation_id, pos_department, category_id)
       VALUES ($1, $2, $3)`,
      [org, d, id],
    );
  return id;
}

const item = (over: Partial<PosProduct> = {}): PosProduct => ({
  posProductId: 'FIX-1',
  barcode: null,
  name: 'Malt drink 33 cl',
  department: 'DRINKS',
  branchCode: 'LK',
  priceKobo: 40_000,
  stockQty: 50,
  active: true,
  variablePrice: false,
  soldByWeight: false,
  ...over,
});

function push(
  products: unknown,
  options: { org?: string; connector?: string; secret?: string; at?: number; body?: string } = {},
) {
  const body = options.body ?? JSON.stringify({ products });
  const at = options.at ?? h.clock.now().getTime() / 1000;
  return h.app.inject({
    method: 'POST',
    url: `/v1/webhooks/pos/${options.connector ?? 'mock_pos'}/${options.org ?? store.org}`,
    headers: {
      'content-type': 'application/json',
      ...signMockPush(options.secret ?? SECRET, body, at),
    },
    payload: body,
  });
}

async function productOf(posProductId: string) {
  return one<{ id: string; category_id: string | null; deleted_in_pos: boolean }>(
    `SELECT id, category_id, deleted_in_pos FROM products
      WHERE organisation_id = $1 AND pos_product_id = $2`,
    [store.org, posProductId],
  );
}

async function priceOf(posProductId: string) {
  const p = await productOf(posProductId);
  return one<{ price_kobo: string; stock_qty: number | null }>(
    `SELECT price_kobo, stock_qty FROM branch_products WHERE branch_id = $1 AND product_id = $2`,
    [store.lk, p.id],
  );
}

const lastRun = () =>
  one<{ kind: string; status: string; products_seen: number; error_code: string | null }>(
    `SELECT kind, status, products_seen, error_code FROM pos_sync_runs
      WHERE organisation_id = $1 ORDER BY started_at DESC, id DESC LIMIT 1`,
    [store.org],
  );

const runCount = async () =>
  (
    await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pos_sync_runs WHERE organisation_id = $1`,
      [store.org],
    )
  ).n;

const errorCode = (res: Awaited<ReturnType<typeof push>>) =>
  res.json<{ error: { code: string } }>().error.code;

beforeAll(async () => {
  h = await identityHarness();
  const a = await staffFixture(h.sql, 'pos-push');
  store.org = a.org;
  store.lk = a.branch;
  await connect(a.org, 'mock_pos', 'api', { seedOrganisation: 'adunni', pushSecret: SECRET });
  store.drinks = await category(a.org, a.branch, 'Drinks', ['DRINKS']);
  // The first pull gives the store its catalogue; pushes then change parts of it.
  await h.modules.pos.pullCatalogue(a.org);

  const b = await staffFixture(h.sql, 'pos-push-csv');
  other.org = b.org;
  await connect(b.org, 'generic_csv', 'file', {});
});

describe('POST /v1/webhooks/pos/{connectorKey}/{organisationId}', () => {
  it('applies a signed price and stock change at once (PO-02), leaving other products alone', async () => {
    const before = await priceOf('FIX-2');
    const { last_success_at: since } = await one<{ last_success_at: Date }>(
      `SELECT last_success_at FROM pos_connections WHERE organisation_id = $1`,
      [store.org],
    );
    h.clock.advance(60_000);
    const res = await push([item({ priceKobo: 42_500, stockQty: 7 })]);
    expect(res.statusCode).toBe(202);
    expect(await priceOf('FIX-1')).toEqual({ price_kobo: '42500', stock_qty: 7 });
    expect(await priceOf('FIX-2')).toEqual(before);
    expect((await productOf('FIX-2')).deleted_in_pos).toBe(false);

    const history = await one<{ price_kobo: string; source: string }>(
      `SELECT price_kobo, source FROM product_price_history WHERE product_id = $1 AND branch_id = $2
        ORDER BY recorded_at DESC, id DESC LIMIT 1`,
      [(await productOf('FIX-1')).id, store.lk],
    );
    expect(history).toEqual({ price_kobo: '42500', source: 'pos_push' });
    expect(await lastRun()).toEqual({
      kind: 'catalogue_push',
      status: 'succeeded',
      products_seen: 1,
      error_code: null,
    });
    // The next pull still asks for everything since the last full pull.
    const conn = await one<{ last_success_at: Date; last_sync_at: Date }>(
      `SELECT last_success_at, last_sync_at FROM pos_connections WHERE organisation_id = $1`,
      [store.org],
    );
    expect(conn.last_success_at).toEqual(since);
    expect(conn.last_sync_at.getTime()).toBeGreaterThan(since.getTime() + 59_000);
    expect(h.logs.some((l) => l.event === 'pos.push_applied' && l.changed === 1)).toBe(true);
  });

  it('creates new products in their mapped category and reports bad rows (POS-004)', async () => {
    const res = await push([
      item({ posProductId: 'NEW-1', name: 'Pineapple juice 1 L', priceKobo: 180_000 }),
      item({ posProductId: 'NEW-2', name: 'Broken', priceKobo: -5 }),
    ]);
    expect(res.statusCode).toBe(202);
    expect((await productOf('NEW-1')).category_id).toBe(store.drinks);
    expect(await productOf('NEW-2')).toBeUndefined();
    expect(await lastRun()).toMatchObject({ products_seen: 2, error_code: 'POS-004' });
  });

  it('marks a product removed when the POS pushes it inactive', async () => {
    expect((await push([item({ posProductId: 'NEW-1', active: false })])).statusCode).toBe(202);
    expect((await productOf('NEW-1')).deleted_in_pos).toBe(true);
  });

  it('refuses a wrong secret, an old timestamp or a missing signature with POS-003', async () => {
    const runs = await runCount();
    const wrong = await push([item({ priceKobo: 1_000 })], { secret: 'x'.repeat(48) });
    expect(wrong.statusCode).toBe(401);
    expect(errorCode(wrong)).toBe('POS-003');

    const replay = await push([item({ priceKobo: 1_000 })], {
      at: h.clock.now().getTime() / 1000 - 301,
    });
    expect(replay.statusCode).toBe(401);

    const unsigned = await h.app.inject({
      method: 'POST',
      url: `/v1/webhooks/pos/mock_pos/${store.org}`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ products: [item({ priceKobo: 1_000 })] }),
    });
    expect(unsigned.statusCode).toBe(401);

    expect((await priceOf('FIX-1')).price_kobo).toBe('42500');
    expect(await runCount()).toBe(runs);
    expect(h.logs.some((l) => l.event === 'webhook.rejected' && l.code === 'POS-003')).toBe(true);
  });

  it('answers POS-003 alike for organisations without that connector, or with it switched off', async () => {
    const elsewhere = await push([item()], { org: other.org });
    expect(elsewhere.statusCode).toBe(401);
    expect(errorCode(elsewhere)).toBe('POS-003');
    const nobody = await push([item()], { org: '01900000-0000-7000-8000-000000000000' });
    expect(nobody.statusCode).toBe(401);

    await h.sql.query(`UPDATE pos_connections SET status = 'disabled' WHERE organisation_id = $1`, [
      store.org,
    ]);
    try {
      expect((await push([item({ priceKobo: 1_000 })])).statusCode).toBe(401);
    } finally {
      await h.sql.query(`UPDATE pos_connections SET status = 'live' WHERE organisation_id = $1`, [
        store.org,
      ]);
    }
    expect((await priceOf('FIX-1')).price_kobo).toBe('42500');
  });

  it('is 404 for connectors that do not take pushes', async () => {
    expect((await push([item()], { connector: 'generic_csv', org: other.org })).statusCode).toBe(
      404,
    );
    expect((await push([item()], { connector: 'square_api' })).statusCode).toBe(404);
  });

  it('refuses a signed body that is not a push (SYS-400)', async () => {
    const res = await push(undefined, { body: '{"items": []}' });
    expect(res.statusCode).toBe(400);
    expect(errorCode(res)).toBe('SYS-400');
    expect((await push(undefined, { body: 'not json' })).statusCode).toBe(400);
  });

  it('turns a failing connection live again when a verified push arrives', async () => {
    await h.sql.query(`UPDATE pos_connections SET status = 'failing' WHERE organisation_id = $1`, [
      store.org,
    ]);
    expect((await push([item({ priceKobo: 43_000 })])).statusCode).toBe(202);
    const { status } = await one<{ status: string }>(
      `SELECT status FROM pos_connections WHERE organisation_id = $1`,
      [store.org],
    );
    expect(status).toBe('live');
  });
});
