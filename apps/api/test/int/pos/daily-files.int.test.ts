// Daily files (PO-03 file mode, PO-06, AD §6.7): at 23:30 WAT each file-mode branch gets a sales/
// refunds file with every posting waiting for the POS and the Skipa till's shift-close; the store
// downloads them, imports the sales file and confirms it, which marks its sales as in the POS.
// The shift-close is also shown live per branch and day.
import { randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const file = { org: '', lk: '', ik: '' };
const api = { org: '', lk: '' };
let ho: Record<string, string>;
let lkManager: Record<string, string>;
let otherHo: Record<string, string>;
const DAY = '2026-11-30';
let seq = 0;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

async function connect(org: string, connector: string, mode: 'api' | 'file') {
  await h.sql.query(
    `INSERT INTO pos_connections (organisation_id, connector_key, mode, config_enc, status,
       skipa_till_id)
     VALUES ($1, $2, $3, $4, 'live', 'TILL-9')`,
    [
      org,
      connector,
      mode,
      h.crypto.encrypt(JSON.stringify({ seedOrganisation: 'adunni' }), `pos_connection:${org}`),
    ],
  );
  await h.sql.query(
    `UPDATE organisations SET pos_mode = $2, pos_connector_key = $3 WHERE id = $1`,
    [org, mode, connector],
  );
}

const line = (qty: number, unit: number) => ({
  productId: randomUUID(),
  barcode: '6156000231187',
  quantity: qty,
  unitPriceKobo: unit,
  lineTotalKobo: qty * unit,
});

async function sale(
  org: string,
  branch: string,
  code: string,
  opts: { qty?: number; channel?: 'card' | 'ussd'; at?: string } = {},
) {
  seq += 1;
  const qty = opts.qty ?? 1;
  const receiptNumber = `R-${code}-${String(70_000 + seq)}`;
  await h.db.withPlatformTx((tx) =>
    h.modules.pos.queueSaleIn(tx, {
      orderId: randomUUID(),
      organisationId: org,
      branchId: branch,
      receiptNumber,
      branchCode: code,
      paidAt: opts.at ?? `${DAY}T11:00:00Z`,
      lines: [line(qty, 50_000)],
      totalKobo: qty * 50_000,
      tenders: [
        { channel: opts.channel ?? 'card', amountKobo: qty * 50_000, reference: `r${seq}` },
      ],
    }),
  );
  return receiptNumber;
}

async function refund(org: string, branch: string, receiptNumber: string) {
  await h.db.withPlatformTx((tx) =>
    h.modules.pos.queueRefundIn(tx, {
      sourceId: randomUUID(),
      organisationId: org,
      branchId: branch,
      originalReceiptNumber: receiptNumber,
      branchCode: 'LK',
      refundedAt: `${DAY}T15:00:00Z`,
      reason: 'refund',
      lines: [line(2, 50_000)],
      totalKobo: 100_000,
      method: 'cash',
    }),
  );
}

type PosFile = {
  id: string;
  kind: string;
  direction: string;
  businessDate: string | null;
  status: string;
  rowCount: number;
  downloadUrl: string;
};
const outbound = async (headers: Record<string, string>) =>
  (await h.get('/v1/store/pos/files', headers))
    .json<PosFile[]>()
    .filter((f) => f.direction === 'outbound');

const postingStatuses = async (org: string) =>
  (
    await h.sql.query<{ status: string; n: number }>(
      `SELECT status, count(*)::int AS n FROM pos_postings WHERE organisation_id = $1
        GROUP BY status ORDER BY status`,
      [org],
    )
  ).rows;

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, 'daily-files');
  file.org = f.org;
  file.lk = f.branch;
  file.ik = (
    await one<{ id: string }>(
      `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
       VALUES ($1, 'IK', 'Ikeja', '1 Street', 'Ikeja', 'live') RETURNING id`,
      [f.org],
    )
  ).id;
  await connect(f.org, 'generic_csv', 'file');
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  lkManager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;

  const a = await staffFixture(h.sql, 'daily-files-api');
  api.org = a.org;
  api.lk = a.branch;
  await connect(a.org, 'mock_pos', 'api');
  otherHo = (await staffSession(h.sql, (await a.user('head_office_admin')).id)).headers;
});

describe('daily sales files and shift-close (PO-03, PO-06)', () => {
  let lkReceipts: string[] = [];

  it('ac-PO-03: each branch gets a sales file with every waiting sale and refund, once', async () => {
    lkReceipts = [
      await sale(file.org, file.lk, 'LK', { qty: 2 }),
      await sale(file.org, file.lk, 'LK', { channel: 'ussd' }),
      await sale(file.org, file.lk, 'LK', { qty: 3 }),
    ];
    await refund(file.org, file.lk, lkReceipts[0] ?? '');
    await sale(file.org, file.ik, 'IK');
    // File-mode postings are never sent over an API.
    const { id: anyPosting } = await one<{ id: string }>(
      `SELECT id FROM pos_postings WHERE organisation_id = $1 LIMIT 1`,
      [file.org],
    );
    expect(await h.modules.pos.post(anyPosting)).toBe('skipped');

    expect(await h.modules.pos.buildDailyFiles(file.org, DAY)).toEqual({ files: 4 });
    const files = await outbound(ho);
    expect(files.map((f) => [f.kind, f.businessDate, f.status, f.rowCount]).sort()).toEqual([
      ['sales_refunds', DAY, 'generated', 1],
      ['sales_refunds', DAY, 'generated', 4],
      ['shift_close', DAY, 'generated', 6],
      ['shift_close', DAY, 'generated', 6],
    ]);
    expect(await postingStatuses(file.org)).toEqual([{ status: 'exported', n: 5 }]);

    // Running again (a retry, or a second 23:30 run) adds nothing.
    expect(await h.modules.pos.buildDailyFiles(file.org, DAY)).toEqual({ files: 0 });
    expect(await outbound(ho)).toHaveLength(4);
  });

  it('downloads a file as CSV and notes the first download', async () => {
    const files = await outbound(ho);
    const lkSales = files.find((f) => f.kind === 'sales_refunds' && f.rowCount === 4);
    if (!lkSales) throw new Error('no LK sales file');
    const res = await h.get(lkSales.downloadUrl, ho);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="skipa-sales-LK-${DAY}.csv"`,
    );
    const rows = res.body.trim().split('\r\n');
    expect(rows[0]).toBe(
      'receipt_number,branch_code,till_id,paid_at_wat,pos_product_id,barcode,quantity,unit_price_naira,line_total_naira,tender_channel,tender_reference,type',
    );
    expect(rows.slice(1).map((r) => r.split(',')[0])).toEqual([...lkReceipts, lkReceipts[0]]);
    expect(rows[1]).toContain(`,TILL-9,${DAY} 12:00:00,`);
    expect(rows[4]).toMatch(/,2,500\.00,1000\.00,cash,refund:[0-9a-f-]+,refund$/);
    expect((await outbound(ho)).find((f) => f.id === lkSales.id)?.status).toBe('downloaded');

    // A manager sees their branch's files only; another organisation sees none of them.
    const mine = await outbound(lkManager);
    expect(mine.length).toBe(2);
    const ikFile = files.find((f) => !mine.some((m) => m.id === f.id));
    if (!ikFile) throw new Error('no IK file');
    expect((await h.get(ikFile.downloadUrl, lkManager)).statusCode).toBe(404);
    expect((await h.get(lkSales.downloadUrl, otherHo)).statusCode).toBe(404);
  });

  it('confirming the sales file marks its sales and refunds as in the POS', async () => {
    const files = await outbound(ho);
    const lkSales = files.find((f) => f.kind === 'sales_refunds' && f.rowCount === 4);
    const shift = files.find((f) => f.kind === 'shift_close');
    if (!lkSales || !shift) throw new Error('files missing');
    const confirm = (id: string, headers = lkManager) =>
      h.post(`/v1/store/pos/files/${id}/confirm`, {}, headers);

    expect((await confirm(lkSales.id)).statusCode).toBe(204);
    expect(await postingStatuses(file.org)).toEqual([
      { status: 'confirmed', n: 4 },
      { status: 'exported', n: 1 },
    ]);
    expect((await confirm(lkSales.id)).statusCode).toBe(204);
    expect((await confirm(shift.id, ho)).statusCode).toBe(409);
    const audit = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit.audit_log
        WHERE action = 'pos.sales_file_confirm' AND target_id = $1`,
      [lkSales.id],
    );
    expect(audit.n).toBe(1);

    // A sale after the run goes into the next file, on its own.
    const late = await sale(file.org, file.lk, 'LK', { at: '2026-12-01T09:00:00Z' });
    expect(await h.modules.pos.buildDailyFiles(file.org, '2026-12-01')).toEqual({ files: 2 });
    const next = (await outbound(ho)).filter((f) => f.businessDate === '2026-12-01');
    expect(next.map((f) => [f.kind, f.rowCount]).sort()).toEqual([
      ['sales_refunds', 1],
      ['shift_close', 6],
    ]);
    const body = (await h.get(next.find((f) => f.kind === 'sales_refunds')?.downloadUrl ?? '', ho))
      .body;
    expect(body).toContain(late);
  });

  it('ac-PO-06: the shift-close totals the Skipa till for a branch and day', async () => {
    const res = await h.get(`/v1/store/shift-close/${DAY}?branchId=${file.lk}`, lkManager);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      date: DAY,
      branchId: file.lk,
      sales: { count: 3, amountKobo: 300_000 },
      byChannel: [
        { channel: 'card', count: 2, amountKobo: 250_000 },
        { channel: 'bank_transfer', count: 0, amountKobo: 0 },
        { channel: 'ussd', count: 1, amountKobo: 50_000 },
      ],
      refunds: { count: 1, amountKobo: 100_000 },
      itemsSold: 6,
    });
    // The LK shift-close file says the same.
    const shifts = (await outbound(ho)).filter(
      (f) => f.kind === 'shift_close' && f.businessDate === DAY,
    );
    const csv = (
      await Promise.all(shifts.map(async (f) => (await h.get(f.downloadUrl, ho)).body))
    ).join('');
    expect(csv).toContain(`${DAY},LK,TILL-9,sales,,3,3000.00`);
    expect(csv).toContain(`${DAY},IK,TILL-9,sales,,1,500.00`);

    expect(
      (await h.get(`/v1/store/shift-close/${DAY}`, lkManager)).json<{
        error: { details: { field: string } };
      }>().error.details.field,
    ).toBe('branchId');
    expect(
      (await h.get(`/v1/store/shift-close/${DAY}?branchId=${file.ik}`, lkManager)).statusCode,
    ).toBe(403);
    expect(
      (await h.get(`/v1/store/shift-close/${DAY}?branchId=${file.lk}`, otherHo)).statusCode,
    ).toBe(404);
  });

  it('an API-mode POS that takes postings gets no files; the 23:30 run queues every organisation', async () => {
    await sale(api.org, api.lk, 'LK');
    expect(await h.modules.pos.buildDailyFiles(api.org, DAY)).toEqual({ files: 0 });

    await h.sql.query(`DELETE FROM pgboss.job WHERE name = 'pos.build_daily_files'`);
    await h.modules.pos.scheduleDailyFiles();
    const { rows } = await h.sql.query<{ org: string; date: string }>(
      `SELECT data->>'organisationId' AS org, data->>'date' AS date FROM pgboss.job
        WHERE name = 'pos.build_daily_files'`,
    );
    expect(rows.map((r) => r.org)).toEqual(expect.arrayContaining([file.org, api.org]));
    expect(new Set(rows.map((r) => r.date)).size).toBe(1);
  });
});
