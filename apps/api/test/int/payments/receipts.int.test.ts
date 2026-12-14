// Receipts for shoppers (SH-18–24, NF-10): the receipt with its signed exit QR, the receipt list,
// email (SH-21) and rating (SH-24); and the SSE stream (AD §6.11) that brings the receipt to the
// confirming screen (8.5 AC: receipt within 5 s).
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import { beforeAll, describe, expect, it } from 'vitest';

import { ExitTokens } from '../../../src/platform/exit-tokens.ts';
import {
  identityHarness,
  ORIGIN,
  staffFixture,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
const tag = randomBytes(3).toString('hex');
let qrCode = '';
let malt = '';

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const dev = (device: string) => ({ 'x-skipa-device': device });

interface Receipt {
  id: string;
  receiptNumber: string;
  orderId: string;
  store: { displayName: string };
  branchName: string;
  items: { name: string; quantity: number; lineTotalKobo: number }[];
  itemCount: number;
  totalKobo: number;
  paymentMethod: string;
  cardLast4: string | null;
  exit: { status: string; validUntil: string; usedAt: string | null; qrPayload: string | null };
  refund: null;
  rating: number | null;
  ratingPrompt: boolean;
}

async function startOrder(device?: string) {
  await h.sql.query(`UPDATE branch_products SET price_synced_at = $2 WHERE branch_id = $1`, [
    fx.branch,
    h.clock.now(),
  ]);
  const d = device ?? (await h.device());
  const checkIn = await h.post('/v1/check-ins', { qrCode }, dev(d));
  const created = await h.post(
    '/v1/orders',
    {
      sessionId: checkIn.json<{ sessionId: string }>().sessionId,
      channel: 'card',
      items: [{ productId: malt, quantity: 2, expectedUnitPriceKobo: 40_000 }],
    },
    { ...dev(d), 'idempotency-key': randomUUID() },
  );
  const orderId = created.json<{ id: string }>().id;
  const pay = await h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { ...dev(d), 'idempotency-key': randomUUID() },
  );
  const { attemptId, reference } = pay.json<{ attemptId: string; reference: string }>();
  return { device: d, orderId, attemptId, reference };
}

async function paidReceipt(device?: string) {
  const o = await startOrder(device);
  h.paystack.settle(o.reference, 'success');
  expect(await h.modules.payments.confirmations.verifyAttempt(o.attemptId)).toBe('paid');
  const { id } = await one<{ id: string }>(`SELECT id FROM receipts WHERE order_id = $1`, [
    o.orderId,
  ]);
  return { ...o, receiptId: id };
}

const getReceipt = (device: string, id: string) => h.get(`/v1/receipts/${id}`, dev(device));

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `rcpt-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET name = $2, paystack_subaccount_code = $3,
       paystack_subaccount_status = 'active' WHERE id = $1`,
    [fx.org, `Mart ${tag}`, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}RC-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
     VALUES ($1, $2, $3, 'Main entrance')`,
    [fx.org, fx.branch, qrCode],
  );
  const { id: cat } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Drinks ${tag}`],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
     VALUES ($1, $2, $3, true)`,
    [fx.branch, cat, fx.org],
  );
  ({ id: malt } = await one<{ id: string }>(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id, weight_grams)
     VALUES ($1, $2, $3, 'Malt drink 33 cl', $4, 330) RETURNING id`,
    [fx.org, `P-${randomUUID()}`, `615${String(randomInt(0, 1e9)).padStart(10, '0')}`, cat],
  ));
  await h.sql.query(
    `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty,
       price_synced_at)
     VALUES ($1, $2, $3, 40000, 10, now())`,
    [fx.branch, malt, fx.org],
  );
});

describe('receipt (SH-18–20, SH-23, NF-10)', () => {
  it('shows the receipt with a signed exit QR that names only the token, branch and expiry', async () => {
    const { device, orderId, receiptId } = await paidReceipt();
    const res = await getReceipt(device, receiptId);
    expect(res.statusCode).toBe(200);
    const receipt = res.json<Receipt>();
    expect(receipt).toMatchObject({
      orderId,
      branchName: expect.stringContaining('Branch') as string,
      items: [{ name: 'Malt drink 33 cl', quantity: 2, lineTotalKobo: 80_000 }],
      itemCount: 2,
      totalKobo: 80_000,
      paymentMethod: 'Card',
      cardLast4: '4081',
      refund: null,
      rating: null,
      ratingPrompt: false,
      exit: { status: 'valid', usedAt: null },
    });
    expect(receipt.receiptNumber).toMatch(/^LK-\d{5}$/);
    // No brand published yet: the receipt still names the store.
    expect(receipt.store.displayName).toBe(`Mart ${tag}`);

    const claims = new ExitTokens(h.exitKeys).verify(receipt.exit.qrPayload ?? '');
    const row = await one<{ exit_token_id: string; exit_valid_until: Date }>(
      `SELECT exit_token_id, exit_valid_until FROM receipts WHERE id = $1`,
      [receiptId],
    );
    expect(claims).toEqual({
      tokenId: row.exit_token_id,
      branchShort: fx.branch.replace(/-/g, '').slice(-8),
      expiresAt: new Date(Math.floor(row.exit_valid_until.getTime() / 1000) * 1000),
    });
  });

  it('is only for the device (or shopper) that paid (RCPT-001)', async () => {
    const { receiptId } = await paidReceipt();
    const res = await getReceipt(await h.device(), receiptId);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'RCPT-001' } });
  });

  it('has no QR once used, expired or refunded', async () => {
    const used = await paidReceipt();
    await h.sql.query(`UPDATE receipts SET exit_token_used_at = now() WHERE id = $1`, [
      used.receiptId,
    ]);
    expect((await getReceipt(used.device, used.receiptId)).json<Receipt>().exit).toMatchObject({
      status: 'used',
      qrPayload: null,
    });

    const refunded = await paidReceipt();
    await h.sql.query(`UPDATE orders SET status = 'refunded' WHERE id = $1`, [refunded.orderId]);
    expect(
      (await getReceipt(refunded.device, refunded.receiptId)).json<Receipt>().exit.status,
    ).toBe('refunded');

    const late = await paidReceipt();
    h.clock.advance(31 * 60_000);
    expect((await getReceipt(late.device, late.receiptId)).json<Receipt>().exit).toMatchObject({
      status: 'expired',
      qrPayload: null,
    });
  });
});

describe('my receipts (SH-21, SH-30)', () => {
  it("lists this device's receipts newest first, a page at a time", async () => {
    const device = await h.device();
    const ids = [];
    for (let i = 0; i < 3; i++) {
      ids.push((await paidReceipt(device)).receiptId);
      h.clock.advance(1_000);
    }
    const first = await h.get('/v1/me/receipts?limit=2', dev(device));
    expect(first.statusCode).toBe(200);
    const page = first.json<{ data: { id: string; storeName: string }[]; nextCursor: string }>();
    expect(page.data.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    expect(page.data[0]).toMatchObject({
      storeName: `Mart ${tag}`,
      totalKobo: 80_000,
      status: 'paid',
      itemCount: 2,
      channel: 'card',
    });
    const second = await h.get(
      `/v1/me/receipts?limit=2&cursor=${encodeURIComponent(page.nextCursor)}`,
      dev(device),
    );
    expect(second.json<{ data: { id: string }[]; nextCursor: null }>()).toEqual({
      data: [expect.objectContaining({ id: ids[0] })],
      nextCursor: null,
    });

    const otherStore = await h.get(`/v1/me/receipts?organisationId=${randomUUID()}`, dev(device));
    expect(otherStore.json<{ data: unknown[] }>().data).toEqual([]);
    const stranger = await h.get('/v1/me/receipts', dev(await h.device()));
    expect(stranger.json<{ data: unknown[] }>().data).toEqual([]);
    expect((await h.get('/v1/me/receipts?cursor=nonsense', dev(device))).statusCode).toBe(400);
  });
});

describe('email and rating (SH-21, SH-24)', () => {
  it('emails the receipt to the address given, and logs the delivery masked', async () => {
    const { device, receiptId } = await paidReceipt();
    const email = `guest-${tag}@example.com`;
    const res = await h.post(
      `/v1/receipts/${receiptId}/email`,
      { email },
      { ...dev(device), 'idempotency-key': randomUUID() },
    );
    expect(res.statusCode).toBe(202);
    const message = await h.lastMessage(email);
    const { receipt_number } = await one<{ receipt_number: string }>(
      `SELECT receipt_number FROM receipts WHERE id = $1`,
      [receiptId],
    );
    expect(message?.subject).toMatch(/^Your receipt from .+ · ₦800$/);
    expect(message?.text).toContain(receipt_number);
    expect(message?.text).toContain('2 × Malt drink 33 cl');
    expect(message?.text).toContain('₦800');
    expect(message?.text).toContain(`https://shop.skipa.test/receipts/${receiptId}`);
    // EM-01: the designed HTML part, from the store via Skipa, thanking a guest without a name.
    expect(message?.html).toContain('Thanks for shopping. You’ve paid ₦800.');
    expect(message?.html).toContain('Malt drink 33 cl');
    expect(message?.html).toContain(receipt_number);
    expect(message?.html).toContain(`href="https://shop.skipa.test/receipts/${receiptId}"`);
    expect(message?.html).toContain('exit code valid until');
    expect(message?.sender?.name).toMatch(/ via Skipa$/);
    expect(message?.sender?.local).toBe('receipts');
    const delivery = await one<{ trigger: string; destination_masked: string }>(
      `SELECT trigger, destination_masked FROM receipt_deliveries WHERE receipt_id = $1`,
      [receiptId],
    );
    expect(delivery).toEqual({
      trigger: 'shopper_request',
      destination_masked: 'g***@example.com',
    });
  });

  it('needs an address from a guest, and limits sends per receipt', async () => {
    const { device, receiptId } = await paidReceipt();
    const send = (body: object) =>
      h.post(`/v1/receipts/${receiptId}/email`, body, {
        ...dev(device),
        'idempotency-key': randomUUID(),
      });
    expect((await send({})).statusCode).toBe(400);
    for (let i = 0; i < 2; i++)
      expect((await send({ email: `a${String(i)}-${tag}@example.com` })).statusCode).toBe(202);
    expect((await send({ email: `z-${tag}@example.com` })).statusCode).toBe(429);
  });

  it('emails a shopper who chose "Email my receipts" when the order is paid', async () => {
    const email = `ada-${tag}@example.com`;
    const shopperId = randomUUID();
    await h.sql.query(
      `INSERT INTO pii.shoppers (id, phone_hmac, phone_enc, phone_masked, name, email_enc,
         email_receipts)
       VALUES ($1, $2, $3, '+234 *** *** 0000', 'Ada', $4, true)`,
      [shopperId, randomBytes(32), randomBytes(16), h.crypto.encrypt(email, 'pii.shoppers.email')],
    );
    const o = await startOrder();
    await h.sql.query(`UPDATE orders SET shopper_id = $2 WHERE id = $1`, [o.orderId, shopperId]);
    h.paystack.settle(o.reference, 'success');
    await h.modules.payments.confirmations.verifyAttempt(o.attemptId);
    expect((await h.lastMessage(email))?.subject).toMatch(/Your receipt from/);
    const delivery = await one<{ trigger: string }>(
      `SELECT d.trigger FROM receipt_deliveries d JOIN receipts r ON r.id = d.receipt_id
        WHERE r.order_id = $1`,
      [o.orderId],
    );
    expect(delivery.trigger).toBe('auto_opt_in');
  });

  it('asks for a rating after the exit and records it (SH-24)', async () => {
    const { device, orderId, receiptId } = await paidReceipt();
    await h.sql.query(`UPDATE orders SET status = 'exited', exited_at = now() WHERE id = $1`, [
      orderId,
    ]);
    expect((await getReceipt(device, receiptId)).json<Receipt>().ratingPrompt).toBe(true);
    const rate = (body: object) => h.post(`/v1/receipts/${receiptId}/rating`, body, dev(device));
    expect((await rate({ score: 6 })).statusCode).toBe(400);
    expect((await rate({ score: 4, comment: '  Quick exit  ' })).statusCode).toBe(204);
    const receipt = (await getReceipt(device, receiptId)).json<Receipt>();
    expect(receipt).toMatchObject({ rating: 4, ratingPrompt: false });
    const row = await one<{ rating_comment: string }>(
      `SELECT rating_comment FROM receipts WHERE id = $1`,
      [receiptId],
    );
    expect(row.rating_comment).toBe('Quick exit');
    expect(
      (await h.post(`/v1/receipts/${receiptId}/rating`, { score: 5 }, dev(await h.device())))
        .statusCode,
    ).toBe(404);
  });
});

describe('SSE stream (AD §6.11)', () => {
  let port = 0;
  beforeAll(async () => {
    await h.app.listen({ host: '127.0.0.1', port: 0 });
    port = (h.app.server.address() as AddressInfo).port;
  });

  /** Open a stream; resolves with the response once the headers arrive. */
  function open(path: string, headers: Record<string, string>) {
    return new Promise<IncomingMessage>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path, headers }, resolve);
      req.on('error', reject);
      req.end();
    });
  }

  it('brings receipt.issued to the confirming screen within 5 seconds (8.5 AC)', async () => {
    const o = await startOrder();
    const res = await open(`/v1/stream?channels=order:${o.orderId}`, {
      ...dev(o.device),
      'x-skipa-client': 'shopper/1.0.0',
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    let text = '';
    const got = new Promise<void>((resolve) => {
      res.on('data', (chunk: Buffer) => {
        text += chunk.toString();
        if (text.includes('event: receipt.issued')) resolve();
      });
    });
    const started = Date.now();
    h.paystack.settle(o.reference, 'success');
    await h.modules.payments.confirmations.verifyAttempt(o.attemptId);
    await Promise.race([got, new Promise((r) => setTimeout(r, 5_000))]);
    res.destroy();
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(text).toContain('event: order.updated');
    const data = /event: receipt\.issued\ndata: (.+)\n/.exec(text)?.[1] ?? '{}';
    expect(JSON.parse(data)).toMatchObject({
      type: 'receipt.issued',
      data: { orderId: o.orderId, receiptId: expect.any(String) as string },
    });
  });

  it("refuses another device's order, unknown channels, and callers with no identity", async () => {
    const o = await startOrder();
    const headers = { ...dev(await h.device()), 'x-skipa-client': 'shopper/1.0.0' };
    const other = await open(`/v1/stream?channels=order:${o.orderId}`, headers);
    expect(other.statusCode).toBe(403);
    other.resume();
    const bad = await open('/v1/stream?channels=everything', headers);
    expect(bad.statusCode).toBe(400);
    bad.resume();
    const branch = await open(`/v1/stream?channels=branch:${fx.branch}`, headers);
    expect(branch.statusCode).toBe(403);
    branch.resume();
    const nobody = await open(`/v1/stream?channels=order:${o.orderId}`, {});
    expect(nobody.statusCode).toBe(401);
    nobody.resume();
  });

  it('lets a guest open the stream with a one-minute ticket, as EventSource cannot send headers', async () => {
    const o = await startOrder();
    const issued = await h.post('/v1/stream/tickets', {}, dev(o.device));
    expect(issued.statusCode).toBe(201);
    const { ticket, expiresAt } = issued.json<{ ticket: string; expiresAt: string }>();
    const left = Date.parse(expiresAt) - h.clock.now().getTime();
    expect(left).toBeGreaterThan(59_000);
    expect(left).toBeLessThanOrEqual(60_000);
    expect(ticket).not.toContain(o.device);

    // Only the page's origin, as EventSource sends it: the answer must let that origin read it.
    const url = `/v1/stream?channels=order:${o.orderId}&ticket=${encodeURIComponent(ticket)}`;
    const res = await open(url, { origin: ORIGIN });
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({
      'access-control-allow-origin': ORIGIN,
      'access-control-allow-credentials': 'true',
    });
    let text = '';
    const got = new Promise<void>((resolve) => {
      res.on('data', (chunk: Buffer) => {
        text += chunk.toString();
        if (text.includes('event: receipt.issued')) resolve();
      });
    });
    h.paystack.settle(o.reference, 'success');
    await h.modules.payments.confirmations.verifyAttempt(o.attemptId);
    await Promise.race([got, new Promise((r) => setTimeout(r, 5_000))]);
    res.destroy();
    expect(text).toContain('event: receipt.issued');

    // The ticket only stands for its own device.
    const mine = (await h.post('/v1/stream/tickets', {}, dev(await h.device()))).json<{
      ticket: string;
    }>().ticket;
    const other = await open(
      `/v1/stream?channels=order:${o.orderId}&ticket=${encodeURIComponent(mine)}`,
      {},
    );
    expect(other.statusCode).toBe(403);
    other.resume();

    const forged = await open(`/v1/stream?channels=order:${o.orderId}&ticket=x.y`, {});
    expect(forged.statusCode).toBe(401);
    forged.resume();

    h.clock.advance(61_000);
    const late = await open(url, {});
    expect(late.statusCode).toBe(401);
    late.resume();

    // A ticket needs a device token; it is not a way in for anyone else.
    const anonymous = await h.post('/v1/stream/tickets', {});
    expect(anonymous.statusCode).toBe(401);
  });
});
