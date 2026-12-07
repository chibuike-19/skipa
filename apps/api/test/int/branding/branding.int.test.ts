// Store branding (BR-01–09): images re-encoded to WebP within their limits; a draft with the
// server's slots and contrast report; publish blocked unless every pair reads; history and
// restore; the Skipa team's list and reset; everything audited; branding_published tracked.
import { randomBytes, randomUUID } from 'node:crypto';

import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const fx = { org: '', branch: '', other: '' };
let ho: Record<string, string>;
let manager: Record<string, string>;
let otherHo: Record<string, string>;
let admin: Record<string, string>;

type Version = {
  id: string;
  version: number;
  status: string;
  draft: Record<string, unknown>;
  tokens: Record<string, unknown>;
  contrast: {
    passes: boolean;
    pairs: { name: string; passes: boolean; suggested?: string | null }[];
  };
  publishedByName?: string | null;
  organisationId?: string;
  storeName?: string;
};
type Asset = { assetId: string; url: string; bytes: number; width: number; height: number };

const key = () => ({ 'idempotency-key': randomUUID() });

function multipart(fields: Record<string, string | Buffer>) {
  const boundary = `----skipa${randomBytes(6).toString('hex')}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    const file = Buffer.isBuffer(value);
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"${
          file ? '; filename="image.png"\r\nContent-Type: image/png' : ''
        }\r\n\r\n`,
      ),
      file ? value : Buffer.from(value),
      Buffer.from('\r\n'),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` };
}

async function upload(headers: Record<string, string>, fields: Record<string, string | Buffer>) {
  const { body, type } = multipart(fields);
  return h.app.inject({
    method: 'POST',
    url: '/v1/store/branding/assets',
    payload: body,
    headers: { ...headers, 'content-type': type },
  });
}

/** A detailed PNG (noise), so compression has real work to do. */
async function noisePng(width: number, height: number) {
  return sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
}

const put = (body: unknown, headers = ho) =>
  h.app.inject({
    method: 'PUT',
    url: '/v1/store/branding/draft',
    payload: body as object,
    headers,
  });

const ADUNNI = { displayName: 'Adunni Mart', primaryColor: '#7A1F4A', accentColor: '#F2B705' };

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, `branding-${tag}`);
  fx.org = f.org;
  fx.branch = f.branch;
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  manager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;
  const g = await staffFixture(h.sql, `branding-other-${tag}`);
  fx.other = g.org;
  otherHo = (await staffSession(h.sql, (await g.user('head_office_admin')).id)).headers;
  const { rows } = await h.sql.query<{ id: string }>(
    `INSERT INTO users (organisation_id, email, name, role, status)
     VALUES (NULL, $1, 'Tolu Admin', 'super_admin', 'active') RETURNING id`,
    [`admin.branding.${tag}@skipa.test`],
  );
  admin = (await staffSession(h.sql, rows[0]?.id ?? '', 'admin')).headers;
});

describe('brand images (BR-05)', () => {
  it('re-encodes a large logo to WebP within 50 KB and serves it', async () => {
    const res = await upload(ho, { kind: 'logo_square', file: await noisePng(1200, 1200) });
    expect(res.statusCode).toBe(201);
    const asset = res.json<Asset>();
    expect(asset.bytes).toBeLessThanOrEqual(50_000);
    expect((asset as Asset & { fileName: string | null }).fileName).toBe('image.png');
    expect(asset.width).toBeLessThanOrEqual(512);
    expect(asset.url).toMatch(
      new RegExp(`^https://assets\\.skipa\\.test/o/${fx.org}/logo-square\\.[0-9a-f]{12}\\.webp$`),
    );
    const served = await h.get(`/dev-assets/${asset.url.split('/').slice(3).join('/')}`);
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
    expect((await sharp(served.rawPayload).metadata()).format).toBe('webp');
  });

  it('keeps a cover within 150 KB; refuses non-images, a missing kind and managers', async () => {
    const cover = await upload(ho, { kind: 'cover', file: await noisePng(2400, 1200) });
    expect(cover.statusCode).toBe(201);
    expect(cover.json<Asset>().bytes).toBeLessThanOrEqual(150_000);
    expect(
      (await upload(ho, { kind: 'cover', file: Buffer.from('not an image') })).statusCode,
    ).toBe(400);
    expect((await upload(ho, { file: await noisePng(10, 10) })).statusCode).toBe(400);
    expect(
      (await upload(manager, { kind: 'logo_square', file: await noisePng(10, 10) })).statusCode,
    ).toBe(403);
    expect((await h.get('/dev-assets/../../etc/passwd')).statusCode).toBe(404);
  });
});

describe('draft, contrast and publish (BR-02–04)', () => {
  let logo = '';
  let draftId = '';

  beforeAll(async () => {
    logo = (await upload(ho, { kind: 'logo_square', file: await noisePng(300, 300) })).json<Asset>()
      .assetId;
  });

  it('validates the draft: colours, image ownership and kind, text limits', async () => {
    expect((await put({ ...ADUNNI, primaryColor: '#7a1f4a' })).statusCode).toBe(400);
    expect((await put({ ...ADUNNI, displayName: 'A' })).statusCode).toBe(400);
    expect((await put({ ...ADUNNI, logoWideAssetId: logo })).statusCode).toBe(400);
    expect((await put({ ...ADUNNI, receiptHeader: 'x'.repeat(201) })).statusCode).toBe(400);
    expect((await put({ ...ADUNNI, socialLinks: { myspace: 'x' } })).statusCode).toBe(400);
    // Another store cannot use this store's image.
    expect((await put({ ...ADUNNI, logoSquareAssetId: logo }, otherHo)).statusCode).toBe(400);
    expect((await put(ADUNNI, manager)).statusCode).toBe(403);
  });

  it('saves one draft with the canvas slots and a passing report', async () => {
    const res = await put({
      ...ADUNNI,
      logoSquareAssetId: logo,
      welcomeMessage: 'Skip the queue at Adunni Mart.',
      socialLinks: { instagram: '@adunnimart' },
    });
    expect(res.statusCode).toBe(200);
    const draft = res.json<Version>();
    draftId = draft.id;
    expect(draft).toMatchObject({ status: 'draft', version: 1, contrast: { passes: true } });
    expect(draft.draft.logoSquareAssetId).toBe(logo);
    expect(draft.tokens).toMatchObject({
      primary: '#7A1F4A',
      primaryHover: '#691B40',
      primaryPressed: '#581635',
      onPrimary: '#FFFFFF',
      primarySubtle: '#F2E9ED',
      onAccent: '#23190F',
      accentSubtle: '#FEF8E6',
      welcomeMessage: 'Skip the queue at Adunni Mart.',
    });
    // Gaps 48, 49: who saved it and when, and the image as uploaded.
    const details = draft as Version & {
      updatedAt: string;
      updatedByName: string | null;
      images: { logoSquare: { assetId: string; fileName: string; bytes: number } | null };
    };
    expect(details.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(typeof details.updatedByName).toBe('string');
    expect(details.images.logoSquare).toMatchObject({ assetId: logo, fileName: 'image.png' });
    expect(details.images.logoSquare?.bytes).toBeGreaterThan(0);
    // Saving again edits the same draft.
    const again = (await put({ ...ADUNNI, logoSquareAssetId: logo })).json<Version>();
    expect(again).toMatchObject({ id: draftId, version: 1 });
    expect(again.draft.welcomeMessage).toBeUndefined();
  });

  it('refuses to publish a hard-to-read colour, with the suggested shade', async () => {
    const saved = (await put({ ...ADUNNI, primaryColor: '#F2C94C' })).json<Version>();
    const failing = saved.contrast.pairs.find((p) => p.name === 'onPrimary/primary');
    expect(saved.contrast.passes).toBe(false);
    expect(failing?.suggested).toMatch(/^#[0-9A-F]{6}$/);
    const res = await h.post('/v1/store/branding/publish', {}, { ...ho, ...key() });
    expect(res.statusCode).toBe(409);
    expect(
      res.json<{ error: { details: { contrast: { passes: boolean } } } }>().error.details.contrast
        .passes,
    ).toBe(false);
    // The suggestion publishes.
    expect(
      (await put({ ...ADUNNI, primaryColor: failing?.suggested ?? '' })).json<Version>().contrast
        .passes,
    ).toBe(true);
  });

  it('publishes to every branch: store page, audit, analytics; replays idempotently', async () => {
    await put({ ...ADUNNI, logoSquareAssetId: logo, welcomeMessage: 'Welcome!' });
    const headers = { ...ho, ...key() };
    const res = await h.post('/v1/store/branding/publish', {}, headers);
    expect(res.statusCode).toBe(200);
    expect(res.json<Version>()).toMatchObject({ id: draftId, status: 'published' });
    expect(res.json<Version>().publishedByName).toBe('Test head_office_admin');
    const replay = await h.post('/v1/store/branding/publish', {}, headers);
    expect(replay.json<Version>().id).toBe(draftId);

    const page = await h.modules.tenancy.publicPage(fx.branch);
    expect(page.brand).toMatchObject({
      displayName: 'Adunni Mart',
      primary: '#7A1F4A',
      primaryHover: '#691B40',
      welcomeMessage: 'Welcome!',
    });
    expect(String((page.brand as Record<string, unknown>).logoSquareUrl)).toMatch(
      /^https:\/\/assets\.skipa\.test\/o\//,
    );

    const { rows: audit } = await h.sql.query<{ action: string }>(
      `SELECT action FROM audit.audit_log WHERE organisation_id = $1 AND target_type = 'branding'
        ORDER BY occurred_at`,
      [fx.org],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['branding.asset_upload', 'branding.draft_save', 'branding.publish']),
    );
    const { rows: events } = await h.sql.query<{ properties: { fields_changed: string } }>(
      `SELECT properties FROM analytics.events WHERE event_name = 'branding_published'
         AND organisation_id = $1`,
      [fx.org],
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.properties.fields_changed).toContain('primaryColor');

    // Nothing left to publish.
    expect((await h.post('/v1/store/branding/publish', {}, { ...ho, ...key() })).statusCode).toBe(
      409,
    );
  });

  it('history and restore: an old version comes back as the draft (BR-03)', async () => {
    await put({ ...ADUNNI, primaryColor: '#B3400F', accentColor: '#1D6F8A' });
    await h.post('/v1/store/branding/publish', {}, { ...ho, ...key() });
    const list = (await h.get('/v1/store/branding', manager)).json<Version[]>();
    expect(list.map((v) => [v.version, v.status])).toEqual([
      [2, 'published'],
      [1, 'superseded'],
    ]);
    const first = list[1];
    const restored = await h.post(`/v1/store/branding/versions/${first?.id ?? ''}/restore`, {}, ho);
    expect(restored.statusCode).toBe(200);
    expect(restored.json<Version>()).toMatchObject({
      status: 'draft',
      version: 3,
      draft: { primaryColor: '#7A1F4A', logoSquareAssetId: logo },
    });
    // Shoppers still see version 2 until head office publishes.
    expect((await h.modules.tenancy.publicPage(fx.branch)).brand.primary).toBe('#B3400F');
    expect(
      (await h.post(`/v1/store/branding/versions/${randomUUID()}/restore`, {}, ho)).statusCode,
    ).toBe(404);
    expect(
      (await h.post(`/v1/store/branding/versions/${restored.json<Version>().id}/restore`, {}, ho))
        .statusCode,
    ).toBe(409);
  });
});

describe('the Skipa team (BR-09)', () => {
  it('lists every live branding with its store; resets one with a reason and an email', async () => {
    const list = await h.get('/v1/admin/branding', admin);
    expect(list.statusCode, list.body).toBe(200);
    const mine = list.json<Version[]>().find((v) => v.organisationId === fx.org);
    expect(mine).toMatchObject({ status: 'published', storeName: `Org branding-${tag}` });
    expect((await h.get('/v1/admin/branding', ho)).statusCode).toBeGreaterThanOrEqual(401);

    const reset = (reason: string) =>
      h.post(`/v1/admin/organisations/${fx.org}/branding/reset`, { reason }, admin);
    expect((await reset('no')).statusCode).toBe(400);
    const res = await reset('Head office asked after a wrong publish');
    expect(res.statusCode).toBe(200);
    expect(res.json<Version>()).toMatchObject({
      status: 'superseded',
      storeName: `Org branding-${tag}`,
    });

    const page = await h.modules.tenancy.publicPage(fx.branch);
    expect(page.brand).toMatchObject({ displayName: `Org branding-${tag}`, primary: '#23336B' });
    const { rows } = await h.sql.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE organisation_id = $1
         AND template_key = 'branding_reset' AND channel = 'email'`,
      [fx.org],
    );
    expect(rows[0]?.n).toBe(1);
    const { rows: audit } = await h.sql.query<{ reason: string }>(
      `SELECT reason FROM audit.audit_log WHERE organisation_id = $1 AND action = 'branding.reset'`,
      [fx.org],
    );
    expect(audit).toEqual([{ reason: 'Head office asked after a wrong publish' }]);
    expect((await reset('Again, by mistake')).statusCode).toBe(409);
  });
});
