// TEMPORARY with modules/catalogue/staging-products.ts: real products added by hand on staging.
import { randomInt } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { CatalogueSchema, ProductSchema } from '@skipa/contracts/schemas';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

const URL = '/v1/staging/products';
const HOURS = 3_600_000;
let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
let ho: Record<string, string>;
let drinks = '';

function ean13(): string {
  const body = `615${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

async function category(org: string, branch: string) {
  const { rows } = await h.sql.query<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'standard', 'Drinks', 'standard', 'standard') RETURNING id`,
    [org],
  );
  const id = rows[0]?.id ?? '';
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active, activated_at)
     VALUES ($1, $2, $3, true, now())`,
    [branch, id, org],
  );
  return id;
}

/** What a shopper's phone gets for this barcode. */
async function scanned(barcode: string) {
  await h.modules.catalogue.rebuildSnapshot(fx.branch);
  const res = await h.app.inject({
    method: 'GET',
    url: `/v1/branches/${fx.branch}/catalogue`,
    headers: {
      'x-skipa-client': 'shopper/1.0.0',
      'x-skipa-device': await h.device(),
      'accept-encoding': 'gzip',
    },
  });
  const catalogue = CatalogueSchema.parse(JSON.parse(gunzipSync(res.rawPayload).toString('utf8')));
  return catalogue.products.find((p) => p.barcode === barcode);
}

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, 'Stg');
  ho = (await staffSession(h.sql, (await fx.user('head_office_admin')).id)).headers;
  drinks = await category(fx.org, fx.branch);
});

describe('products added by hand on staging', () => {
  it('a new product can be scanned, and its price does not expire after a day', async () => {
    const barcode = ean13();
    const res = await h.post(
      URL,
      { barcode, name: 'Real malt 33 cl', priceKobo: 65_000, categoryId: drinks },
      ho,
    );
    expect(res.statusCode).toBe(200);
    expect(ProductSchema.parse(res.json())).toMatchObject({
      barcode,
      name: 'Real malt 33 cl',
      categoryId: drinks,
      weightGrams: 500,
      readiness: 'ready',
      branchPrices: [{ branchId: fx.branch, priceKobo: 65_000 }],
    });
    expect(await scanned(barcode)).toMatchObject({ status: 'available', priceKobo: 65_000 });
    h.clock.advance(72 * HOURS);
    expect(await scanned(barcode)).toMatchObject({ status: 'available' });
    h.clock.advance(-72 * HOURS);
  });

  it('sending the barcode again changes the same product and keeps its weight', async () => {
    const barcode = ean13();
    const first = await h.post(
      URL,
      { barcode, name: 'Milk', priceKobo: 90_000, categoryId: drinks, weightGrams: 170 },
      ho,
    );
    const again = await h.post(
      URL,
      { barcode, name: 'Milk 160 g', priceKobo: 95_000, categoryId: drinks },
      ho,
    );
    expect(again.json()).toMatchObject({
      id: first.json<{ id: string }>().id,
      name: 'Milk 160 g',
      weightGrams: 170,
      branchPrices: [{ priceKobo: 95_000 }],
    });
  });

  it('refuses a mistyped barcode, one the store already sells, and another store’s category', async () => {
    const good = ean13();
    const wrongDigit = `${good.slice(0, 12)}${(Number(good[12]) + 1) % 10}`;
    const body = { barcode: good, name: 'Soap', priceKobo: 50_000, categoryId: drinks };
    const typo = await h.post(URL, { ...body, barcode: wrongDigit }, ho);
    expect(typo.statusCode).toBe(400);
    expect(typo.json()).toMatchObject({
      error: { details: { field: 'barcode', reason: 'invalid' } },
    });

    await h.sql.query(
      `INSERT INTO products (organisation_id, pos_product_id, barcode, name) VALUES ($1, 'POS-1', $2, 'Till soap')`,
      [fx.org, good],
    );
    const taken = await h.post(URL, body, ho);
    expect(taken.statusCode).toBe(400);
    expect(taken.json()).toMatchObject({
      error: { details: { field: 'barcode', reason: 'in_use', productName: 'Till soap' } },
    });

    const other = await staffFixture(h.sql, 'Stg2');
    const foreign = await category(other.org, other.branch);
    const res = await h.post(URL, { ...body, barcode: ean13(), categoryId: foreign }, ho);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { details: { field: 'categoryId' } } });
  });

  it('is for store staff who manage the catalogue', async () => {
    const body = { barcode: ean13(), name: 'Soap', priceKobo: 50_000, categoryId: drinks };
    expect((await h.post(URL, body)).statusCode).toBe(401);
    const checker = await fx.user('exit_checker');
    const session = await staffSession(h.sql, checker.id, 'exit', fx.branch);
    expect((await h.post(URL, body, session.headers)).statusCode).toBeGreaterThanOrEqual(401);
  });
});

describe('in production', () => {
  it('the route does not exist', async () => {
    const production = await identityHarness({ appEnv: 'production' });
    expect(production.app.hasRoute({ method: 'POST', url: URL })).toBe(false);
    expect(h.app.hasRoute({ method: 'POST', url: URL })).toBe(true);
  });
});
