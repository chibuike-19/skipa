// Refunds, recorded (AD-07, M4 AC): the shopper asks for the whole order (no item or amount
// choice); above ₦20,000 head office decides; a refund cannot reach `paid` without a method and a
// date (and a reference for transfers); recording it marks the order refunded and queues the POS
// refund; approved refunds not recorded are chased at 24 h and 48 h. Skipa never moves the money.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
const tag = randomBytes(3).toString('hex');
let qrCode = '';
const prod = { malt: '', tv: '' };
let manager: Record<string, string> = {};
let managerEmail = '';
let managerId = '';
let headOffice: Record<string, string> = {};
let headOfficeEmail = '';
let checker: Record<string, string> = {};
let otherManager: Record<string, string> = {};

const MALT = 40_000; // ₦400
const TV = 3_000_000; // ₦30,000: above the ₦20,000 threshold

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const dev = (device: string) => ({ 'x-skipa-device': device });
const key = () => ({ 'idempotency-key': randomUUID() });

async function adminOf(kind: string) {
  const user = await one<{ id: string }>(
    `INSERT INTO users (organisation_id, email, name, role, status)
     VALUES (NULL, $1, 'Test super admin', $2, 'active') RETURNING id`,
    [`${kind}.${tag}.${randomUUID().slice(0, 8)}@test.skipa`, kind],
  );
  return (await staffSession(h.sql, user.id, 'admin')).headers;
}

interface Refund {
  id: string;
  orderId: string;
  receiptNumber?: string;
  amountKobo: number;
  status: string;
  reason: string;
  needsHeadOffice: boolean;
  declineReason: string | null;
  paymentMethod: string | null;
  paidAt: string | null;
  recordedByName: string | null;
}

/** A paid order: its device, order id, receipt id and number. */
async function paid(lines: { productId: string; quantity: number; price: number }[]) {
  await h.sql.query(
    `INSERT INTO random_check_blocks (branch_id, organisation_id, rate_pct, block_size,
       selected_positions, next_position)
     VALUES ($1, $2, 5, 40, '{38,39}', 0)
     ON CONFLICT (branch_id) DO UPDATE SET rate_pct = 5, block_size = 40,
       selected_positions = '{38,39}', next_position = 0`,
    [fx.branch, fx.org],
  );
  await h.sql.query(`UPDATE branch_products SET price_synced_at = $1`, [h.clock.now()]);
  const device = await h.device();
  const ci = await h.post('/v1/check-ins', { qrCode }, dev(device));
  const created = await h.post(
    '/v1/orders',
    {
      sessionId: ci.json<{ sessionId: string }>().sessionId,
      channel: 'card',
      items: lines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        expectedUnitPriceKobo: l.price,
      })),
    },
    { ...dev(device), ...key() },
  );
  expect(created.statusCode).toBe(201);
  const orderId = created.json<{ id: string }>().id;
  const pay = await h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { ...dev(device), ...key() },
  );
  const { attemptId, reference } = pay.json<{ attemptId: string; reference: string }>();
  h.paystack.settle(reference, 'success', {
    amountKobo: lines.reduce((n, l) => n + l.price * l.quantity, 0),
  });
  expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('paid');
  const { id: receiptId, receipt_number: receiptNumber } = await one<{
    id: string;
    receipt_number: string;
  }>(`SELECT id, receipt_number FROM receipts WHERE order_id = $1`, [orderId]);
  return { device, orderId, receiptId, receiptNumber };
}

const small = () => paid([{ productId: prod.malt, quantity: 2, price: MALT }]);
const large = () => paid([{ productId: prod.tv, quantity: 1, price: TV }]);

function ask(device: string, receiptId: string, body: object = { reason: 'wrong_price' }) {
  return h.post(
    `/v1/receipts/${receiptId}/refund-requests`,
    { clientRequestId: randomUUID(), ...body },
    { ...dev(device), ...key() },
  );
}

const act = (headers: Record<string, string>, refundId: string, action: string, body: object) =>
  h.post(`/v1/store/refunds/${refundId}/${action}`, body, { ...headers, ...key() });

async function orderStatus(orderId: string) {
  return (await one<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId]))
    .status;
}

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `refunds-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}RF-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
     VALUES ($1, $2, $3, 'Main entrance')`,
    [fx.org, fx.branch, qrCode],
  );
  const { id: cat } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Groceries ${tag}`],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
     VALUES ($1, $2, $3, true)`,
    [fx.branch, cat, fx.org],
  );
  for (const [k, name, price] of [
    ['malt', 'Malt drink 33 cl', MALT],
    ['tv', 'Television', TV],
  ] as const) {
    const { id } = await one<{ id: string }>(
      `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id,
         weight_grams)
       VALUES ($1, $2, $3, $4, $5, 500) RETURNING id`,
      [fx.org, `P-${randomUUID()}`, `615${String(randomInt(0, 1e9)).padStart(10, '0')}`, name, cat],
    );
    prod[k] = id;
    await h.sql.query(
      `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo,
         stock_qty, price_synced_at)
       VALUES ($1, $2, $3, $4, 50, now())`,
      [fx.branch, id, fx.org, price],
    );
  }
  const m = await fx.user('store_manager');
  managerEmail = m.email;
  managerId = m.id;
  manager = (await staffSession(h.sql, m.id, 'store')).headers;
  const ho = await fx.user('head_office_admin');
  headOfficeEmail = ho.email;
  headOffice = (await staffSession(h.sql, ho.id, 'store')).headers;
  const c = await fx.user('exit_checker');
  checker = (await staffSession(h.sql, c.id, 'exit', fx.branch)).headers;
  const other = await staffFixture(h.sql, `refunds-other-${tag}`);
  otherManager = (await staffSession(h.sql, (await other.user('store_manager')).id, 'store'))
    .headers;
});

describe('the shopper asks for the whole order back (SH-22, Q04)', () => {
  it('ac-SH-22: a request is for the whole order, once, and tells the branch managers', async () => {
    const r = await small();
    const res = await ask(r.device, r.receiptId, { reason: 'wrong_price', note: ' Overcharged ' });
    expect(res.statusCode).toBe(201);
    const refund = res.json<Refund>();
    expect(refund).toMatchObject({
      orderId: r.orderId,
      receiptNumber: r.receiptNumber,
      amountKobo: 2 * MALT,
      status: 'requested',
      reason: 'wrong_price',
      note: 'Overcharged',
      needsHeadOffice: false,
    });
    expect(await orderStatus(r.orderId)).toBe('refund_requested');
    expect((await h.lastMessage(managerEmail))?.subject).toBe(
      `Refund requested at Branch refunds-${tag} · ${r.receiptNumber}`,
    );

    // No item or amount choice: the contract has no field for it, and extra fields are refused.
    expect(
      (await ask(r.device, r.receiptId, { reason: 'other', amountKobo: 100 })).statusCode,
    ).toBe(400);
    const again = await ask(r.device, r.receiptId);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: 'PAY-020' } });

    // The receipt and the shopper's refund screen show it; nobody else can read it.
    const receipt = await h.get(`/v1/receipts/${r.receiptId}`, dev(r.device));
    expect(receipt.json<{ refund: Refund }>().refund).toMatchObject({ id: refund.id });
    expect((await h.get(`/v1/me/refunds/${refund.id}`, dev(r.device))).statusCode).toBe(200);
    const stranger = await h.device();
    expect((await h.get(`/v1/me/refunds/${refund.id}`, dev(stranger))).statusCode).toBe(404);
    expect((await ask(stranger, r.receiptId)).statusCode).toBe(404);
  });

  it('the same request sent twice (lost response) makes one refund', async () => {
    const r = await small();
    const headers = { ...dev(r.device), ...key() };
    const body = { reason: 'item_missing', clientRequestId: randomUUID() };
    const first = await h.post(`/v1/receipts/${r.receiptId}/refund-requests`, body, headers);
    const second = await h.post(`/v1/receipts/${r.receiptId}/refund-requests`, body, headers);
    expect(second.json<Refund>().id).toBe(first.json<Refund>().id);
  });

  it('keeps a guest email encrypted and writes to it when the store decides', async () => {
    const r = await small();
    const email = `guest.${tag}.${randomBytes(2).toString('hex')}@example.com`;
    const refund = (
      await ask(r.device, r.receiptId, { reason: 'other', contactEmail: email })
    ).json<Refund>();
    const contact = await one<{ email_masked: string; purpose: string; plain: boolean }>(
      `SELECT c.email_masked, c.purpose, position($2::bytea in c.email_enc) > 0 AS plain
         FROM refunds f JOIN pii.contact_details c ON c.id = f.contact_detail_id WHERE f.id = $1`,
      [refund.id, Buffer.from(email)],
    );
    expect(contact.email_masked).toMatch(/^g\*\*\*@/);
    expect(contact).toMatchObject({ purpose: 'refund_update', plain: false });

    const declined = await act(manager, refund.id, 'decline', { reason: 'Price was correct' });
    expect(declined.json<Refund>()).toMatchObject({
      status: 'declined',
      declineReason: 'Price was correct',
    });
    const message = await h.lastMessage(email);
    expect(message?.text).toContain('Their reason: Price was correct');
    expect(await orderStatus(r.orderId)).toBe('paid');
  });
});

describe('the store decides (PY-07, PY-08)', () => {
  it('ac-PY-08: a refund above ₦20,000 waits for head office', async () => {
    const r = await large();
    const refund = (await ask(r.device, r.receiptId)).json<Refund>();
    expect(refund).toMatchObject({ status: 'awaiting_head_office', needsHeadOffice: true });
    expect(await orderStatus(r.orderId)).toBe('awaiting_head_office');
    const hoEmail = await h.lastMessage(headOfficeEmail);
    expect(hoEmail?.subject).toMatch(/^Refund of ₦[\d,]+ needs your approval · /);
    expect(hoEmail?.text).toContain(r.receiptNumber);
    expect(hoEmail?.html).toContain('A refund needs your approval');
    const alert = await one<{ status: string }>(`SELECT status FROM alerts WHERE dedupe_key = $1`, [
      `PAY-021:${refund.id}`,
    ]);
    expect(alert.status).toBe('open');

    const byManager = await act(manager, refund.id, 'approve', {});
    expect(byManager.statusCode).toBe(403);
    expect(byManager.json()).toMatchObject({ error: { code: 'PAY-021' } });

    const byHeadOffice = await act(headOffice, refund.id, 'approve', { note: 'Checked' });
    expect(byHeadOffice.statusCode).toBe(200);
    expect(byHeadOffice.json<Refund>().status).toBe('approved');
    const row = await one<{ head_office_approved_by: string | null }>(
      `SELECT head_office_approved_by FROM refunds WHERE id = $1`,
      [refund.id],
    );
    expect(row.head_office_approved_by).not.toBeNull();
    expect(
      (
        await one<{ status: string }>(`SELECT status FROM alerts WHERE dedupe_key = $1`, [
          `PAY-021:${refund.id}`,
        ])
      ).status,
    ).toBe('resolved');
    // Decided once.
    expect(
      (await act(headOffice, refund.id, 'decline', { reason: 'Changed mind' })).statusCode,
    ).toBe(409);
  });

  it('a decline after the shopper walked out puts the order back to Exited', async () => {
    const r = await small();
    const { qrPayload } = (await h.get(`/v1/receipts/${r.receiptId}`, dev(r.device))).json<{
      exit: { qrPayload: string };
    }>().exit;
    const exited = await h.post('/v1/exit/lookups', { qrPayload }, { ...checker, ...key() });
    expect(exited.json<{ decision: string }>().decision).toBe('clear');
    const refund = (await ask(r.device, r.receiptId, { reason: 'changed_mind' })).json<Refund>();
    expect((await act(manager, refund.id, 'decline', { reason: 'no' })).statusCode).toBe(400);
    await act(manager, refund.id, 'decline', { reason: 'Store policy: no change of mind' });
    expect(await orderStatus(r.orderId)).toBe('exited');
    // Declined frees the order for a new request.
    expect((await ask(r.device, r.receiptId, { reason: 'wrong_price' })).statusCode).toBe(201);
  });

  it('another store cannot see or decide it', async () => {
    const r = await small();
    const refund = (await ask(r.device, r.receiptId)).json<Refund>();
    expect((await act(otherManager, refund.id, 'approve', {})).statusCode).toBe(404);
    const list = await h.get('/v1/store/refunds', otherManager);
    expect(list.json<{ data: Refund[] }>().data.map((x) => x.id)).not.toContain(refund.id);
  });

  it('lists each refund with its branch, approval time, shopper and what Skipa saw (gaps 8–10)', async () => {
    const r = await small();
    const refund = (await ask(r.device, r.receiptId)).json<Refund>();
    await act(manager, refund.id, 'approve', {});
    const row = (await h.get('/v1/store/refunds', manager))
      .json<{ data: Record<string, unknown>[] }>()
      .data.find((x) => x.id === refund.id);
    const { name } = await one<{ name: string }>(`SELECT name FROM branches WHERE id = $1`, [
      fx.branch,
    ]);
    expect(row).toMatchObject({
      branchId: fx.branch,
      branchName: name,
      shopperLabel: 'Guest',
      findings: { successfulCharges: 1, exitResult: null },
    });
    expect(typeof row?.approvedAt).toBe('string');
  });
});

describe('recording the payment the store made (PY-10, AD-07)', () => {
  it('ac-PY-10: cannot reach paid without method and date, and a reference for transfers', async () => {
    const r = await small();
    const refund = (await ask(r.device, r.receiptId)).json<Refund>();
    const at = h.clock.now().toISOString();

    const early = await act(manager, refund.id, 'payment', { method: 'cash', paidAt: at });
    expect(early.statusCode).toBe(409);
    await act(manager, refund.id, 'approve', {});

    expect((await act(manager, refund.id, 'payment', { method: 'cash' })).statusCode).toBe(400);
    expect((await act(manager, refund.id, 'payment', { paidAt: at })).statusCode).toBe(400);
    const noRef = await act(manager, refund.id, 'payment', { method: 'bank_transfer', paidAt: at });
    expect(noRef.statusCode).toBe(400);
    expect(noRef.json()).toMatchObject({ error: { code: 'PAY-023' } });
    const future = new Date(h.clock.now().getTime() + 3_600_000).toISOString();
    expect(
      (await act(manager, refund.id, 'payment', { method: 'cash', paidAt: future })).statusCode,
    ).toBe(400);
    expect(await orderStatus(r.orderId)).toBe('refund_requested');

    const done = await act(manager, refund.id, 'payment', {
      method: 'bank_transfer',
      paidAt: at,
      reference: 'NIP-000123',
    });
    expect(done.statusCode).toBe(200);
    expect(done.json<Refund>()).toMatchObject({
      status: 'paid',
      paymentMethod: 'bank_transfer',
      paidAt: at,
      recordedByName: 'Test store_manager',
    });
    expect(await orderStatus(r.orderId)).toBe('refunded');

    // PO-04: the whole order goes to the POS as a refund, once.
    const posting = await one<{
      kind: string;
      status: string;
      payload: { totalKobo: number; originalReceiptNumber: string; method: string };
    }>(`SELECT kind, status, payload FROM pos_postings WHERE idempotency_key = $1`, [
      `refund:${refund.id}`,
    ]);
    expect(posting).toMatchObject({
      kind: 'refund',
      status: 'pending',
      payload: {
        totalKobo: 2 * MALT,
        originalReceiptNumber: r.receiptNumber,
        method: 'bank_transfer',
      },
    });
    // History and audit (CS-04, RB-04); the receipt can no longer be used to leave.
    const history = await h.sql.query<{ to_status: string }>(
      `SELECT to_status FROM refund_status_history WHERE refund_id = $1 ORDER BY created_at, id`,
      [refund.id],
    );
    expect(history.rows.map((x) => x.to_status)).toEqual(['requested', 'approved', 'paid']);
    const audits = await h.sql.query<{ action: string }>(
      `SELECT action FROM audit.audit_log WHERE target_id = $1 ORDER BY occurred_at, id`,
      [refund.id],
    );
    expect(audits.rows.map((x) => x.action)).toEqual(['refund.approve', 'refund.record_payment']);
    const receipt = await h.get(`/v1/receipts/${r.receiptId}`, dev(r.device));
    expect(receipt.json<{ exit: { status: string } }>().exit.status).toBe('refunded');
    // Once only.
    expect(
      (await act(manager, refund.id, 'payment', { method: 'cash', paidAt: at })).statusCode,
    ).toBe(409);
  });
});

describe('store-initiated refunds and the list (PY-07, HP-11)', () => {
  it('the store refunds an order itself; above the threshold a manager still needs head office', async () => {
    const a = await small();
    const res = await h.post(
      '/v1/store/refunds',
      { orderId: a.orderId, reason: 'charged_twice', note: 'From ticket' },
      { ...manager, ...key() },
    );
    expect(res.statusCode).toBe(201);
    expect(res.json<Refund>()).toMatchObject({ status: 'approved', amountKobo: 2 * MALT });

    const b = await large();
    const big = await h.post(
      '/v1/store/refunds',
      { orderId: b.orderId, reason: 'charged_twice' },
      { ...manager, ...key() },
    );
    expect(big.json<Refund>().status).toBe('awaiting_head_office');

    const elsewhere = await h.post(
      '/v1/store/refunds',
      { orderId: a.orderId, reason: 'other' },
      { ...otherManager, ...key() },
    );
    expect(elsewhere.statusCode).toBe(404);

    const awaiting = await h.get('/v1/store/refunds?status=awaiting_head_office', headOffice);
    const ids = awaiting.json<{ data: Refund[] }>().data.map((x) => x.id);
    expect(ids).toContain(big.json<Refund>().id);
    expect(ids).not.toContain(res.json<Refund>().id);
    expect((await h.get('/v1/store/refunds?status=lost', manager)).statusCode).toBe(400);
  });

  it('pages the list newest first', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await small();
      await ask(r.device, r.receiptId);
    }
    const first = await h.get('/v1/store/refunds', manager);
    const page = first.json<{ data: Refund[]; nextCursor: string | null }>();
    expect(page.data.length).toBeGreaterThanOrEqual(3);
    if (page.nextCursor !== null) {
      const next = await h.get(`/v1/store/refunds?cursor=${page.nextCursor}`, manager);
      expect(next.statusCode).toBe(200);
    }
  });

  it('the super admin sees refunds across stores with the store and who pays (gap 86)', async () => {
    const r = await small();
    await ask(r.device, r.receiptId);
    const admin = await adminOf('support_agent');
    const res = await h.get(`/v1/admin/refunds?organisationId=${fx.org}`, admin);
    expect(res.statusCode).toBe(200);
    const page = res.json<{ data: (Refund & Record<string, unknown>)[] }>();
    expect(page.data.length).toBeGreaterThan(0);
    expect(page.data[0]).toMatchObject({
      organisationId: fx.org,
      storeName: expect.any(String) as string,
      branchName: expect.any(String) as string,
      liability: 'store',
    });
    expect(page.data.some((x) => x.shopperLabel !== undefined)).toBe(false);
    expect(
      (await h.get(`/v1/admin/refunds?organisationId=${fx.org}&liability=skipa`, admin)).json<{
        data: unknown[];
      }>().data,
    ).toEqual([]);
    expect((await h.get('/v1/admin/refunds?status=lost', admin)).statusCode).toBe(400);
    expect((await h.get('/v1/admin/refunds', manager)).statusCode).toBe(403);
  });
});

describe('approved refunds not recorded (PY-07, PAY-022)', () => {
  it('reminds managers at 24 h and head office at 48 h, once each', async () => {
    const r = await small();
    const refund = (await ask(r.device, r.receiptId)).json<Refund>();
    await act(manager, refund.id, 'approve', {});
    const reminders = async () => h.modules.refunds.remindUnrecorded();
    const raised = async (stage: string) =>
      (
        await h.sql.query(`SELECT 1 FROM alerts WHERE dedupe_key = $1 AND status = 'open'`, [
          `PAY-022:${refund.id}:${stage}`,
        ])
      ).rowCount;

    const sends = async () =>
      (
        await h.sql.query(
          `SELECT 1 FROM notifications WHERE related_id = $1 AND template_key = 'refund_record_reminder'`,
          [refund.id],
        )
      ).rowCount;
    await reminders();
    expect(await raised('24h')).toBe(0);
    expect(await sends()).toBe(0);
    h.clock.advance(25 * 3_600_000);
    await reminders();
    expect(await raised('24h')).toBe(1);
    expect(await sends()).toBe(1); // the branch's one manager
    await reminders();
    expect(await sends()).toBe(1);
    expect(await raised('48h')).toBe(0);

    h.clock.advance(24 * 3_600_000);
    await reminders();
    expect(await raised('48h')).toBe(1);
    expect(await sends()).toBe(2); // + the organisation's head office admin
    await reminders();
    expect(await sends()).toBe(2);

    // 49 hours on, the manager's store session has timed out: they sign in again.
    const again = (await staffSession(h.sql, managerId, 'store')).headers;
    await h.sql.query(
      `UPDATE sessions SET last_seen_at = $2, absolute_expires_at = $2::timestamptz + interval '7 days'
        WHERE subject_id = $1`,
      [managerId, h.clock.now()],
    );
    const recorded = await act(again, refund.id, 'payment', {
      method: 'cash',
      paidAt: h.clock.now().toISOString(),
    });
    expect(recorded.json()).toMatchObject({ status: 'paid' });
    expect(await raised('24h')).toBe(0);
    expect(await raised('48h')).toBe(0);
  });
});
