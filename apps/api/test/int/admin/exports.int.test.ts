// Exports (SD-05, SA-07, RB-07): a store exports its own data (managers only their branches and
// their own exports), the super admin exports any store; every export is audited; the CSV is
// built by exports.build and downloads for 24 hours.
import { randomBytes, randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const fx = { org: '', lk: '', ik: '' };
let ho: Record<string, string>;
let manager: Record<string, string>;
let admin: Record<string, string>;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}
const id = async (sql: string, params: unknown[] = []) =>
  (await one<{ id: string }>(sql, params)).id;
const key = () => ({ 'idempotency-key': randomUUID() });

type Export = { id: string; status: string; rowCount: number | null; downloadUrl: string | null };

async function receipt(branch: string, n: number, total: number) {
  const device = await id(
    `INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`,
  );
  const order = await id(
    `INSERT INTO orders (organisation_id, branch_id, device_id, order_number, status, item_count,
       total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
     VALUES ($1, $2, $3, $4, 'paid', 1, $5, 0, 0, $4, now()) RETURNING id`,
    [fx.org, branch, device, `EX-${tag}-${String(n)}`, total],
  );
  await h.sql.query(
    `INSERT INTO receipts (order_id, organisation_id, branch_id, receipt_number, exit_token_id,
       exit_valid_until, dispute_evidence)
     VALUES ($1, $2, $3, $4, gen_random_uuid(), now() + interval '1 hour', '{}')`,
    [order, fx.org, branch, `X${tag}-${String(n)}`],
  );
}

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, `exports-${tag}`);
  fx.org = f.org;
  fx.lk = f.branch;
  fx.ik = await id(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
     VALUES ($1, 'IK', 'Ikeja', '1 Street', 'Ikeja', 'live') RETURNING id`,
    [f.org],
  );
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  manager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;
  admin = (
    await staffSession(
      h.sql,
      await id(
        `INSERT INTO users (organisation_id, email, name, role, status)
         VALUES (NULL, $1, 'Ola Admin', 'super_admin', 'active') RETURNING id`,
        [`admin.exports.${tag}@skipa.test`],
      ),
      'admin',
    )
  ).headers;
  await receipt(fx.lk, 1, 250_050);
  await receipt(fx.lk, 2, 90_000);
  await receipt(fx.ik, 3, 40_000);
});

describe('store exports (SD-05)', () => {
  let exportId = '';

  it('head office exports receipts: audited, built, downloadable as CSV', async () => {
    const res = await h.post(
      '/v1/store/exports',
      { dataset: 'receipts', format: 'csv', filters: {} },
      { ...ho, ...key() },
    );
    expect(res.statusCode).toBe(202);
    const created = res.json<Export>();
    expect(created).toMatchObject({ status: 'queued', downloadUrl: null });
    exportId = created.id;
    const audit = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'export.create' AND target_id = $1
         AND organisation_id = $2`,
      [exportId, fx.org],
    );
    expect(audit.n).toBe(1);

    await h.modules.exports.build(exportId);
    const ready = (await h.get(`/v1/store/exports/${exportId}`, ho)).json<Export>();
    expect(ready).toMatchObject({
      status: 'ready',
      rowCount: 3,
      downloadUrl: `/v1/exports/${exportId}/download`,
    });
    const file = await h.get(ready.downloadUrl ?? '', ho);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('text/csv; charset=utf-8');
    const lines = file.body.trim().split('\r\n');
    expect(lines[0]).toBe(
      'receipt_number,store,branch,issued_at_wat,status,items,total_naira,channel,payment_reference,exit_flagged',
    );
    expect(lines).toHaveLength(4);
    expect(lines.some((l) => l.startsWith(`X${tag}-1,`) && l.includes(',2500.50,'))).toBe(true);
  });

  it('managers export their own branches only, and not head office data', async () => {
    const create = (body: unknown) => h.post('/v1/store/exports', body, { ...manager, ...key() });
    expect(
      (await create({ dataset: 'receipts', format: 'csv', filters: { branchId: fx.ik } }))
        .statusCode,
    ).toBe(403);
    expect((await create({ dataset: 'audit_log', format: 'csv', filters: {} })).statusCode).toBe(
      403,
    );
    expect((await create({ dataset: 'transactions', format: 'csv', filters: {} })).statusCode).toBe(
      400,
    );
    expect((await create({ dataset: 'receipts', format: 'xlsx', filters: {} })).statusCode).toBe(
      400,
    );
    expect(
      (await create({ dataset: 'receipts', format: 'csv', filters: { colour: 'red' } })).statusCode,
    ).toBe(400);

    const mine = await create({ dataset: 'receipts', format: 'csv', filters: { branchId: fx.lk } });
    expect(mine.statusCode).toBe(202);
    await h.modules.exports.build(mine.json<Export>().id);
    expect(
      (await h.get(`/v1/store/exports/${mine.json<Export>().id}`, manager)).json<Export>().rowCount,
    ).toBe(2);
    // Head office's export is not the manager's.
    expect((await h.get(`/v1/store/exports/${exportId}`, manager)).statusCode).toBe(404);
    expect((await h.get(`/v1/exports/${exportId}/download`, manager)).statusCode).toBe(404);
  });

  it('lists the store’s exports: head office all of them, a manager their own (gaps 61, 70)', async () => {
    type Listed = Export & {
      format: string;
      requestedByName: string | null;
      filters: Record<string, unknown>;
      expiresAt: string | null;
      completedAt: string | null;
    };
    const all = await h.get('/v1/store/exports', ho);
    expect(all.statusCode).toBe(200);
    const list = all.json<{ data: Listed[]; nextCursor: string | null }>().data;
    expect(list.length).toBeGreaterThanOrEqual(2);
    const first = list.find((e) => e.id === exportId);
    expect(first).toMatchObject({
      dataset: 'receipts',
      format: 'csv',
      rowCount: 3,
      status: 'ready',
    });
    expect(typeof first?.requestedByName).toBe('string');
    expect(first?.expiresAt).not.toBeNull();
    expect(first?.completedAt).not.toBeNull();
    const fromManager = list.find((e) => e.id !== exportId);
    expect(fromManager?.filters).toMatchObject({ branchId: fx.lk });

    const mine = (await h.get('/v1/store/exports', manager)).json<{ data: Listed[] }>().data;
    expect(mine.map((e) => e.id)).not.toContain(exportId);
    expect(mine.length).toBeGreaterThanOrEqual(1);

    const other = await staffFixture(h.sql, `exports-other-${tag}`);
    const otherHo = (await staffSession(h.sql, (await other.user('head_office_admin')).id)).headers;
    expect((await h.get('/v1/store/exports', otherHo)).json()).toEqual({
      data: [],
      nextCursor: null,
    });
  });

  it('the link stops working after 24 hours', async () => {
    h.clock.advance(25 * 3_600_000);
    await h.sql.query(
      `UPDATE sessions SET last_seen_at = $1, absolute_expires_at = $1::timestamptz + interval '1 day'`,
      [h.clock.now()],
    );
    expect((await h.get(`/v1/store/exports/${exportId}`, ho)).json<Export>()).toMatchObject({
      status: 'expired',
      downloadUrl: null,
    });
    expect((await h.get(`/v1/exports/${exportId}/download`, ho)).statusCode).toBe(404);
    h.clock.advance(-25 * 3_600_000);
    await h.sql.query(`UPDATE sessions SET last_seen_at = $1`, [h.clock.now()]);
  });
});

describe('platform exports (SA-07)', () => {
  it('the super admin exports one store’s transactions; stores cannot reach it', async () => {
    const res = await h.post(
      '/v1/admin/exports',
      { dataset: 'transactions', format: 'csv', filters: { organisationId: fx.org } },
      { ...admin, ...key() },
    );
    expect(res.statusCode).toBe(202);
    const { id: adminExport } = res.json<Export>();
    await h.modules.exports.build(adminExport);
    const ready = (await h.get(`/v1/admin/exports/${adminExport}`, admin)).json<Export>();
    expect(ready).toMatchObject({ status: 'ready', rowCount: 3 });
    expect((await h.get(ready.downloadUrl ?? '', admin)).statusCode).toBe(200);
    expect((await h.get(`/v1/exports/${adminExport}/download`, ho)).statusCode).toBe(404);
    expect((await h.get(`/v1/store/exports/${adminExport}`, ho)).statusCode).toBe(404);
  });

  describe('every dataset', () => {
    it('builds for a store and the platform without errors', async () => {
      const storeSets = [
        'receipts',
        'exit_checks',
        'refunds',
        'disputes',
        'support_tickets',
        'reconciliation',
        'audit_log',
        'shoppers',
      ];
      for (const dataset of storeSets) {
        const res = await h.post(
          '/v1/store/exports',
          { dataset, format: 'csv', filters: { from: '2026-01-01', to: '2027-12-31' } },
          { ...ho, ...key() },
        );
        expect(res.statusCode, dataset).toBe(202);
        await h.modules.exports.build(res.json<Export>().id);
        expect(
          (await h.get(`/v1/store/exports/${res.json<Export>().id}`, ho)).json<Export>().status,
          dataset,
        ).toBe('ready');
      }
      for (const dataset of ['transactions', 'stores']) {
        const res = await h.post(
          '/v1/admin/exports',
          { dataset, format: 'csv', filters: {} },
          { ...admin, ...key() },
        );
        await h.modules.exports.build(res.json<Export>().id);
        expect(
          (await h.get(`/v1/admin/exports/${res.json<Export>().id}`, admin)).json<Export>().status,
          dataset,
        ).toBe('ready');
      }
    });
  });
});
