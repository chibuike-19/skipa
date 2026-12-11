// Exit checks (PRD 6, 6.6 AC, EX-01–07, SH-23): a receipt that is not flagged clears in one scan;
// a receipt cannot be used twice, even by two checkers at once; invalid receipts say why; flagged
// receipts need every flagged item ticked; weights within tolerance; the open check is resumed by
// a re-scan and abandoned after 30 minutes; every check reaches the dashboard stream.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import pg from 'pg';
import { beforeAll, describe, expect, inject, it } from 'vitest';

import { NOTIFY_CHANNEL } from '../../../src/platform/realtime.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
let fx: Awaited<ReturnType<typeof staffFixture>>;
const tag = randomBytes(3).toString('hex');
const qr: Record<string, string> = {};
const prod = { malt: '', tv: '' };
let ikBranch = '';
let checkerA: Record<string, string> = {};
let checkerB: Record<string, string> = {};
let checkerUser = '';
let manager: Record<string, string> = {};

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

const dev = (device: string) => ({ 'x-skipa-device': device });

interface Decision {
  checkId: string;
  decision: 'clear' | 'flagged' | 'invalid';
  invalidReason: string | null;
  usedAt: string | null;
  randomCheck: boolean;
  largeBasket: boolean;
  expectedWeightGrams: number | null;
  weightRangeGrams: { min: number; max: number } | null;
  branchName?: string | null;
  receipt: { receiptNumber: string; itemCount: number; exitValidUntil?: string } | null;
  items: {
    orderItemId: string;
    name: string;
    quantity: number;
    unitPriceKobo?: number;
    lineTotalKobo?: number;
    flagged: boolean;
    flagReason: string | null;
  }[];
}

/** A paid order at `branchId`: its receipt id, number and exit QR. */
async function paid(
  lines: { productId: string; quantity: number; price: number }[] = [
    { productId: prod.malt, quantity: 2, price: 40_000 },
  ],
  branch: 'LK' | 'IK' = 'LK',
) {
  const branchId = branch === 'LK' ? fx.branch : ikBranch;
  // Keep random checks out of the way: the block's picks are at positions no test reaches.
  await h.sql.query(
    `INSERT INTO random_check_blocks (branch_id, organisation_id, rate_pct, block_size,
       selected_positions, next_position)
     VALUES ($1, $2, 5, 40, '{38,39}', 0)
     ON CONFLICT (branch_id) DO UPDATE SET rate_pct = 5, block_size = 40,
       selected_positions = '{38,39}', next_position = 0`,
    [branchId, fx.org],
  );
  await h.sql.query(`UPDATE branch_products SET price_synced_at = $1`, [h.clock.now()]);
  const device = await h.device();
  const ci = await h.post('/v1/check-ins', { qrCode: qr[branch] }, dev(device));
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
    { ...dev(device), 'idempotency-key': randomUUID() },
  );
  expect(created.statusCode).toBe(201);
  const orderId = created.json<{ id: string }>().id;
  const pay = await h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { ...dev(device), 'idempotency-key': randomUUID() },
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
  const receipt = await h.get(`/v1/receipts/${receiptId}`, dev(device));
  const qrPayload = receipt.json<{ exit: { qrPayload: string } }>().exit.qrPayload;
  return { device, orderId, receiptId, receiptNumber, qrPayload };
}

function lookup(headers: Record<string, string>, body: object) {
  return h.post('/v1/exit/lookups', body, { ...headers, 'idempotency-key': randomUUID() });
}

function complete(headers: Record<string, string>, checkId: string, body: object) {
  return h.post(`/v1/exit/checks/${checkId}/complete`, body, {
    ...headers,
    'idempotency-key': randomUUID(),
  });
}

async function orderStatus(orderId: string) {
  return (await one<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId]))
    .status;
}

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `exit-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(`UPDATE branches SET skipa_enabled = true WHERE id = $1`, [fx.branch]);
  ({ id: ikBranch } = await one<{ id: string }>(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status, skipa_enabled)
     VALUES ($1, 'IK', $2, '7 Isaac John', 'Ikeja', 'live', true) RETURNING id`,
    [fx.org, `Ikeja ${tag}`],
  ));
  for (const [code, branchId] of [
    ['LK', fx.branch],
    ['IK', ikBranch],
  ] as const) {
    qr[code] =
      `QR-${code}-${String.fromCharCode(65 + randomInt(0, 26))}EX-${String(randomInt(10, 99))}`;
    await h.sql.query(
      `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
       VALUES ($1, $2, $3, 'Main entrance')`,
      [fx.org, branchId, qr[code]],
    );
  }
  const { id: cat } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Drinks ${tag}`],
  );
  for (const branchId of [fx.branch, ikBranch])
    await h.sql.query(
      `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
       VALUES ($1, $2, $3, true)`,
      [branchId, cat, fx.org],
    );
  for (const [key, name, price, grams] of [
    ['malt', 'Malt drink 33 cl', 40_000, 330],
    ['tv', 'Television', 3_000_000, 9_000],
  ] as const) {
    const { id } = await one<{ id: string }>(
      `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id,
         weight_grams)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        fx.org,
        `P-${randomUUID()}`,
        `615${String(randomInt(0, 1e9)).padStart(10, '0')}`,
        name,
        cat,
        grams,
      ],
    );
    prod[key] = id;
    for (const branchId of [fx.branch, ikBranch])
      await h.sql.query(
        `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo,
           stock_qty, price_synced_at)
         VALUES ($1, $2, $3, $4, 50, now())`,
        [branchId, id, fx.org, price],
      );
  }
  const a = await fx.user('exit_checker');
  const b = await fx.user('exit_checker');
  checkerUser = a.id;
  checkerA = (await staffSession(h.sql, a.id, 'exit', fx.branch)).headers;
  checkerB = (await staffSession(h.sql, b.id, 'exit', fx.branch)).headers;
  const m = await fx.user('store_manager');
  manager = (await staffSession(h.sql, m.id, 'store', fx.branch)).headers;
});

describe('clear in one scan (EX-01, EX-02, 6.6 AC)', () => {
  it('a receipt that is not flagged clears in one scan and the order is Exited', async () => {
    const r = await paid();
    const res = await lookup(checkerA, { qrPayload: r.qrPayload });
    expect(res.statusCode).toBe(200);
    const d = res.json<Decision>();
    expect(d).toMatchObject({
      decision: 'clear',
      invalidReason: null,
      receipt: { receiptNumber: r.receiptNumber, itemCount: 2 },
      items: [{ name: 'Malt drink 33 cl', quantity: 2, flagged: false }],
    });
    expect(await orderStatus(r.orderId)).toBe('exited');
    const check = await one<{ result: string; decision: string; checker_user_id: string }>(
      `SELECT result, decision, checker_user_id FROM exit_checks WHERE id = $1`,
      [d.checkId],
    );
    expect(check).toEqual({ result: 'clear', decision: 'clear', checker_user_id: checkerUser });
    const receipt = await h.get(`/v1/receipts/${r.receiptId}`, dev(r.device));
    expect(receipt.json<{ exit: { status: string } }>().exit.status).toBe('used');
  });

  it('a receipt cannot be used twice (RCPT-002)', async () => {
    const r = await paid();
    await lookup(checkerA, { qrPayload: r.qrPayload });
    const again = await lookup(checkerB, { qrPayload: r.qrPayload });
    expect(again.json<Decision>()).toMatchObject({
      decision: 'invalid',
      invalidReason: 'already_used',
      receipt: { receiptNumber: r.receiptNumber },
    });
    expect(again.json<Decision>().usedAt).not.toBeNull();
  });

  it('two checkers scanning at the same moment: one clear, one "already used" (6.6 AC)', async () => {
    const r = await paid();
    const both = await Promise.all([
      lookup(checkerA, { qrPayload: r.qrPayload }),
      lookup(checkerB, { qrPayload: r.qrPayload }),
    ]);
    const decisions = both.map((b) => b.json<Decision>());
    expect(decisions.map((d) => d.decision).sort()).toEqual(['clear', 'invalid']);
    expect(decisions.find((d) => d.decision === 'invalid')?.invalidReason).toBe('already_used');
  });

  it('a typed receipt number works like the QR (EX-03)', async () => {
    const r = await paid();
    const res = await lookup(checkerA, { receiptNumber: r.receiptNumber });
    expect(res.json<Decision>().decision).toBe('clear');
  });
});

describe('invalid receipts say why (EX-02, SH-23)', () => {
  it('not found, other branch, expired, refunded', async () => {
    expect(
      (await lookup(checkerA, { receiptNumber: 'LK-99999' })).json<Decision>().invalidReason,
    ).toBe('not_found');

    const ikeja = await paid(undefined, 'IK');
    expect(
      (await lookup(checkerA, { qrPayload: ikeja.qrPayload })).json<Decision>().invalidReason,
    ).toBe('other_branch');
    expect(
      (await lookup(checkerA, { receiptNumber: ikeja.receiptNumber })).json<Decision>()
        .invalidReason,
    ).toBe('other_branch');

    const refunded = await paid();
    await h.sql.query(`UPDATE orders SET status = 'refunded' WHERE id = $1`, [refunded.orderId]);
    expect(
      (await lookup(checkerA, { qrPayload: refunded.qrPayload })).json<Decision>().invalidReason,
    ).toBe('refunded');

    const late = await paid();
    h.clock.advance(31 * 60_000);
    const expired = await lookup(checkerA, { qrPayload: late.qrPayload });
    expect(expired.json<Decision>().invalidReason).toBe('expired');
    expect(await orderStatus(late.orderId)).toBe('paid');
    const logged = await one<{ result: string; invalid_reason: string }>(
      `SELECT result, invalid_reason FROM exit_checks WHERE id = $1`,
      [expired.json<Decision>().checkId],
    );
    expect(logged).toEqual({ result: 'invalid', invalid_reason: 'expired' });
  });

  it('refuses a forged QR (EXIT-002) and a request with neither or both inputs', async () => {
    const r = await paid();
    const [v, kid, payload] = r.qrPayload.split('.');
    const forged = await lookup(checkerA, { qrPayload: `${v}.${kid}.${payload}.AAAA` });
    expect(forged.statusCode).toBe(400);
    expect(forged.json()).toMatchObject({ error: { code: 'EXIT-002' } });
    expect((await lookup(checkerA, {})).statusCode).toBe(400);
    expect(
      (await lookup(checkerA, { qrPayload: r.qrPayload, receiptNumber: r.receiptNumber }))
        .statusCode,
    ).toBe(400);
  });

  it('is for exit checkers on an exit session only', async () => {
    const r = await paid();
    expect((await lookup(manager, { qrPayload: r.qrPayload })).statusCode).toBe(403);
  });
});

describe('what the exit screens show (SKP-22 contract additions)', () => {
  it('lists line prices and the end of the exit window', async () => {
    const r = await paid();
    const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
    expect(d.items).toEqual([
      expect.objectContaining({ quantity: 2, unitPriceKobo: 40_000, lineTotalKobo: 80_000 }),
    ]);
    const { exit_valid_until: until } = await one<{ exit_valid_until: Date }>(
      `SELECT exit_valid_until FROM receipts WHERE id = $1`,
      [r.receiptId],
    );
    expect(d.receipt?.exitValidUntil).toBe(until.toISOString());
    expect(d.branchName).toBeNull();
  });

  it('names the branch of a receipt from another branch (RCPT-005) and the end of an expired window', async () => {
    const ikeja = await paid(undefined, 'IK');
    for (const body of [{ qrPayload: ikeja.qrPayload }, { receiptNumber: ikeja.receiptNumber }])
      expect((await lookup(checkerA, body)).json<Decision>()).toMatchObject({
        invalidReason: 'other_branch',
        branchName: `Ikeja ${tag}`,
      });

    const late = await paid();
    h.clock.advance(31 * 60_000);
    const expired = (await lookup(checkerA, { qrPayload: late.qrPayload })).json<Decision>();
    expect(expired.invalidReason).toBe('expired');
    expect(new Date(expired.receipt?.exitValidUntil ?? '').getTime()).toBeLessThan(
      h.clock.now().getTime(),
    );
  });

  it('GET /v1/exit/checks/{id} returns an open check as the lookup did, then 404 once completed', async () => {
    const r = await paid([{ productId: prod.tv, quantity: 1, price: 3_000_000 }]);
    const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
    expect(d.decision).toBe('flagged');

    const again = await h.get(`/v1/exit/checks/${d.checkId}`, checkerB);
    expect(again.statusCode).toBe(200);
    expect(again.json<Decision>()).toEqual(d);

    expect((await h.get(`/v1/exit/checks/${d.checkId}`, manager)).statusCode).toBe(403);
    const unknown = await h.get(`/v1/exit/checks/${randomUUID()}`, checkerA);
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: { code: 'EXIT-003' } });

    await complete(checkerA, d.checkId, {
      result: 'match',
      tickedOrderItemIds: d.items.map((i) => i.orderItemId),
    });
    expect((await h.get(`/v1/exit/checks/${d.checkId}`, checkerA)).statusCode).toBe(404);

    const clear = (
      await lookup(checkerA, { qrPayload: (await paid()).qrPayload })
    ).json<Decision>();
    expect((await h.get(`/v1/exit/checks/${clear.checkId}`, checkerA)).statusCode).toBe(404);
  });
});

describe('flagged checks (EX-04–07, 6.5)', () => {
  it('needs every flagged item ticked, then records a match (EXIT-007)', async () => {
    const r = await paid([
      { productId: prod.tv, quantity: 1, price: 3_000_000 },
      { productId: prod.malt, quantity: 1, price: 40_000 },
    ]);
    const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
    expect(d.decision).toBe('flagged');
    const tv = d.items.find((i) => i.name === 'Television');
    const malt = d.items.find((i) => i.name === 'Malt drink 33 cl');
    expect(tv).toMatchObject({ flagged: true, flagReason: 'Over the price threshold' });
    expect(malt?.flagged).toBe(false);
    expect(await orderStatus(r.orderId)).toBe('paid');

    const early = await complete(checkerA, d.checkId, { result: 'match', tickedOrderItemIds: [] });
    expect(early.statusCode).toBe(422);
    expect(early.json()).toMatchObject({
      error: { code: 'EXIT-007', details: { missingOrderItemIds: [tv?.orderItemId] } },
    });

    // A re-scan resumes the open check instead of "already used".
    const resumed = (await lookup(checkerB, { qrPayload: r.qrPayload })).json<Decision>();
    expect(resumed).toMatchObject({ checkId: d.checkId, decision: 'flagged' });

    const done = await complete(checkerA, d.checkId, {
      result: 'match',
      tickedOrderItemIds: [tv?.orderItemId],
    });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({ id: d.checkId, result: 'match', decision: 'flagged' });
    expect(await orderStatus(r.orderId)).toBe('exited');
    expect(
      (await complete(checkerA, d.checkId, { result: 'match', tickedOrderItemIds: [] })).statusCode,
    ).toBe(404);
  });

  it('a mismatch needs a reason and alerts the manager (EXIT-006)', async () => {
    const r = await paid([{ productId: prod.tv, quantity: 1, price: 3_000_000 }]);
    const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
    const ids = d.items.map((i) => i.orderItemId);
    expect(
      (await complete(checkerA, d.checkId, { result: 'mismatch', tickedOrderItemIds: ids }))
        .statusCode,
    ).toBe(400);
    const res = await complete(checkerA, d.checkId, {
      result: 'mismatch',
      tickedOrderItemIds: ids,
      mismatchReasons: ['item_missing'],
      notes: '  One TV box empty ',
    });
    expect(res.json()).toMatchObject({ result: 'mismatch', notes: 'One TV box empty' });
    const alert = await one<{ code: string; scope: string; branch_id: string }>(
      `SELECT code, scope, branch_id FROM alerts WHERE dedupe_key = $1`,
      [`EXIT-006:${d.checkId}`],
    );
    expect(alert).toEqual({ code: 'EXIT-006', scope: 'branch', branch_id: fx.branch });

    // The manager marks it resolved with what was done; Needs action no longer lists it.
    const resolve = (headers: Record<string, string>, body: object, id = d.checkId) =>
      h.post(`/v1/store/exit-checks/${id}/resolve`, body, headers);
    const note = { note: 'Shopper paid for the TV at till 2' };
    expect((await resolve(checkerA, note)).statusCode).toBe(403); // checkers cannot
    const other = await staffFixture(h.sql, `exit-other-${tag}`);
    const otherHo = (await staffSession(h.sql, (await other.user('head_office_admin')).id)).headers;
    expect((await resolve(otherHo, note)).statusCode).toBe(404); // another store's check
    expect((await resolve(manager, { note: 'ok' })).statusCode).toBe(400);
    const done = await resolve(manager, note);
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({
      id: d.checkId,
      result: 'mismatch',
      mismatchResolution: 'Shopper paid for the TV at till 2',
      mismatchResolvedByName: expect.any(String) as string,
      mismatchResolvedAt: expect.stringMatching(/^2\d{3}-/) as string,
    });
    expect((await resolve(manager, note)).statusCode).toBe(409); // once
    const closed = await one<{ status: string }>(
      `SELECT status FROM alerts WHERE dedupe_key = $1`,
      [`EXIT-006:${d.checkId}`],
    );
    expect(closed.status).toBe('resolved');
    const live = await h.get('/v1/store/live', manager);
    expect(
      live
        .json<{ needsAction: { linkPath: string | null }[] }>()
        .needsAction.some((a) => a.linkPath === `/exit-log?check=${d.checkId}`),
    ).toBe(false);
    const audit = await one<{ reason: string }>(
      `SELECT reason FROM audit.audit_log WHERE action = 'exit.mismatch_resolve' AND target_id = $1`,
      [d.checkId],
    );
    expect(audit.reason).toBe('Shopper paid for the TV at till 2');
    const log = await h.get(`/v1/store/exit-checks?branchId=${fx.branch}&result=mismatch`, manager);
    expect(
      log
        .json<{ data: { id: string; mismatchResolvedAt: string | null }[] }>()
        .data.find((c) => c.id === d.checkId)?.mismatchResolvedAt,
    ).not.toBeNull();

    // Only a mismatch can be resolved.
    const clear = await paid([{ productId: prod.malt, quantity: 1, price: 40_000 }]);
    const cd = (await lookup(checkerA, { qrPayload: clear.qrPayload })).json<Decision>();
    expect((await resolve(manager, note, cd.checkId)).statusCode).toBe(409);
  });

  it('weighs a large basket: within tolerance stays, outside flags everything (EX-04, EX-05)', async () => {
    // 16 items > 15 (large basket).
    const r = await paid([{ productId: prod.malt, quantity: 16, price: 40_000 }]);
    const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
    expect(d).toMatchObject({
      decision: 'flagged',
      largeBasket: true,
      expectedWeightGrams: 5_280,
      weightRangeGrams: { min: 5_121, max: 5_439 },
    });
    expect(d.items[0]?.flagged).toBe(false);
    const weigh = (grams: number) =>
      h.post(`/v1/exit/checks/${d.checkId}/weight`, { actualWeightGrams: grams }, checkerA);
    expect((await weigh(5_300)).json()).toEqual({
      withinTolerance: true,
      deltaBps: 38,
      requiresFullCheck: false,
    });
    expect((await weigh(4_000)).json()).toMatchObject({
      withinTolerance: false,
      requiresFullCheck: true,
    });
    const blocked = await complete(checkerA, d.checkId, {
      result: 'match',
      tickedOrderItemIds: [],
    });
    expect(blocked.json()).toMatchObject({ error: { code: 'EXIT-007' } });
    const ok = await complete(checkerA, d.checkId, {
      result: 'mismatch',
      tickedOrderItemIds: d.items.map((i) => i.orderItemId),
      mismatchReasons: ['weight_out_of_tolerance'],
    });
    expect(ok.json()).toMatchObject({ actualWeightGrams: 4_000, expectedWeightGrams: 5_280 });
  });

  it('abandons a check left open for 30 minutes', async () => {
    const r = await paid([{ productId: prod.tv, quantity: 1, price: 3_000_000 }]);
    const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
    h.clock.advance(31 * 60_000);
    expect(await h.modules.exit.abandonOpenChecks()).toBeGreaterThanOrEqual(1);
    const row = await one<{ result: string }>(`SELECT result FROM exit_checks WHERE id = $1`, [
      d.checkId,
    ]);
    expect(row.result).toBe('abandoned');
  });
});

describe('shift summary, exit log and live stream (EX-06, SD-01, SD-05)', () => {
  it("counts this checker's shift", async () => {
    const res = await h.get('/v1/exit/shift-summary', checkerA);
    expect(res.statusCode).toBe(200);
    const s = res.json<{
      checks: number;
      flagged: number;
      mismatches: number;
      invalid: number;
      clear: number;
    }>();
    expect(s.checks).toBeGreaterThanOrEqual(10);
    expect(s.mismatches).toBeGreaterThanOrEqual(2);
    expect(s.invalid).toBeGreaterThanOrEqual(5);
    expect(s.clear).toBeGreaterThanOrEqual(3);
  });

  it('lists the branch exit log for the manager, filtered and paged', async () => {
    const all = await h.get(`/v1/store/exit-checks?branchId=${fx.branch}`, manager);
    expect(all.statusCode).toBe(200);
    const everything = all.json<{
      data: { id: string; checkerName: string; checkerId?: string; paidAt?: string | null }[];
    }>().data;
    expect(everything.length).toBeGreaterThanOrEqual(10);
    expect(everything[0]?.checkerName).toBe('Test exit_checker');
    // Gaps 14–15: who checked (for the checker filter) and when the order was paid.
    const { id: checkerId } = await one<{ id: string }>(
      `SELECT checker_user_id AS id FROM exit_checks WHERE id = $1`,
      [everything[0]?.id],
    );
    expect(everything[0]?.checkerId).toBe(checkerId);
    expect(everything.some((c) => typeof c.paidAt === 'string')).toBe(true);
    // Pages (the contract has no limit parameter; the dashboard pages by 50).
    const { id: managerId } = await one<{ id: string }>(
      `SELECT subject_id AS id FROM sessions WHERE token_hash = sha256($1::bytea)`,
      [Buffer.from((manager.authorization ?? '').replace('Bearer ', ''))],
    );
    const actor = {
      id: managerId,
      name: 'Manager',
      email: 'm@test.skipa',
      role: 'store_manager' as const,
      organisationId: fx.org,
      branchIds: [fx.branch],
      permissions: [],
    };
    const first = await h.modules.exit.checkLog(actor, { branchId: fx.branch, limit: 3 });
    expect(first.data).toHaveLength(3);
    const second = await h.modules.exit.checkLog(actor, {
      branchId: fx.branch,
      limit: 3,
      cursor: first.nextCursor ?? '',
    });
    expect(second.data.map((c) => c.id)).toEqual(everything.slice(3, 6).map((c) => c.id));
    const mismatches = await h.get(
      `/v1/store/exit-checks?branchId=${fx.branch}&result=mismatch`,
      manager,
    );
    expect(
      mismatches.json<{ data: { result: string }[] }>().data.every((c) => c.result === 'mismatch'),
    ).toBe(true);
    expect((await h.get(`/v1/store/exit-checks?branchId=${ikBranch}`, manager)).statusCode).toBe(
      403,
    );
  });

  it('searches the log and filters open checks on the server, so pages stay complete', async () => {
    const r = await paid([{ productId: prod.tv, quantity: 1, price: 3_000_000 }]);
    const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
    type Log = { data: { id: string; receiptNumber: string | null; result: string | null }[] };
    const list = async (query: string) =>
      (await h.get(`/v1/store/exit-checks?branchId=${fx.branch}&${query}`, manager)).json<Log>()
        .data;
    const open = await list('result=open');
    expect(open.some((c) => c.id === d.checkId)).toBe(true);
    expect(open.every((c) => c.result === null)).toBe(true);
    const receipt = open.find((c) => c.id === d.checkId)?.receiptNumber ?? '';
    expect(receipt).not.toBe('');
    const found = await list(`q=${encodeURIComponent(receipt.toLowerCase())}`);
    expect(found.map((c) => c.id)).toContain(d.checkId);
    expect(found.every((c) => c.receiptNumber === receipt)).toBe(true);
    expect((await list('q=EXIT_CHECKER')).length).toBeGreaterThan(0); // the checker's name
    expect(await list('q=%25%25')).toEqual([]); // wildcards are plain text
  });

  it('sums up the exit log for a period, in total and per checker', async () => {
    type Figures = {
      checks: number;
      flagged: number;
      byResult: Record<string, number>;
      mismatchRateBps: number | null;
      medianFlaggedCheckSeconds: number | null;
      medianPaymentToCheckSeconds: number | null;
    };
    type Summary = {
      total: Figures;
      checkers: { id: string; name: string; figures: Figures }[];
      fastestFlagged: { checkerId: string; decision: string; durationMs: number }[];
    };
    const path = '/v1/store/exit-checks/summary';

    // A day of its own with known checks: A 4 s match, 10 s mismatch and one still open; B one clear.
    const ids = await h.sql.query<{ id: string }>(
      `SELECT s.subject_id AS id FROM sessions s
        WHERE s.token_hash = ANY (ARRAY[sha256($1::bytea), sha256($2::bytea)])
        ORDER BY s.token_hash = sha256($1::bytea) DESC`,
      [checkerA, checkerB].map((c) => Buffer.from((c.authorization ?? '').replace('Bearer ', ''))),
    );
    const [a, b] = ids.rows.map((r) => r.id);
    const r = await paid([{ productId: prod.malt, quantity: 1, price: 40_000 }]);
    const { orderId } = await one<{ orderId: string }>(
      `UPDATE orders SET paid_at = '2020-03-02T10:00:00Z' WHERE id =
         (SELECT order_id FROM receipts WHERE id = $1) RETURNING id AS "orderId"`,
      [r.receiptId],
    );
    const add = (
      who: string | undefined,
      time: string,
      decision: string,
      result: string | null,
      ms: number | null,
      order: string | null,
    ) =>
      h.sql.query(
        `INSERT INTO exit_checks (organisation_id, branch_id, checker_user_id, lookup_method,
           lookup_value_masked, decision, result, started_at, completed_at, duration_ms, order_id)
         SELECT $1, $2, $3, lookup_method, '****', $4, $5, $6::timestamptz,
                $6::timestamptz + make_interval(secs => $7::int / 1000.0), $7::int, $8
           FROM exit_checks WHERE branch_id = $2 LIMIT 1`,
        [fx.org, fx.branch, who, decision, result, `2020-03-02T${time}Z`, ms, order],
      );
    await add(a, '10:01:00', 'flagged', 'match', 4_000, orderId);
    await add(a, '10:03:00', 'flagged', 'mismatch', 10_000, orderId);
    await add(a, '10:04:00', 'flagged', null, null, null);
    await add(b, '10:05:00', 'clear', 'clear', 1_000, null);

    const day = 'from=2020-03-02T00:00:00Z&to=2020-03-03T00:00:00Z';
    const res = await h.get(`${path}?branchId=${fx.branch}&${day}&checkerId=${a ?? ''}`, manager);
    expect(res.statusCode).toBe(200);
    const s = res.json<Summary>();
    expect(s.total).toEqual({
      checks: 4,
      flagged: 3,
      byResult: { clear: 1, match: 1, mismatch: 1, invalid: 0, abandoned: 0, open: 1 },
      mismatchRateBps: 5_000,
      medianFlaggedCheckSeconds: 7,
      medianPaymentToCheckSeconds: 120,
    });
    expect(s.checkers).toHaveLength(2);
    expect(s.checkers.find((c) => c.id === a)?.figures.checks).toBe(3);
    expect(s.checkers.find((c) => c.id === b)?.figures).toEqual({
      checks: 1,
      flagged: 0,
      byResult: { clear: 1, match: 0, mismatch: 0, invalid: 0, abandoned: 0, open: 0 },
      mismatchRateBps: null,
      medianFlaggedCheckSeconds: null,
      medianPaymentToCheckSeconds: null,
    });
    expect(s.fastestFlagged.map((c) => c.durationMs)).toEqual([4_000, 10_000]);

    // No checks: zeros and nulls, not an error. Scope as for the log itself.
    const none = (
      await h.get(`${path}?from=2019-01-01T00:00:00Z&to=2019-01-02T00:00:00Z`, manager)
    ).json<Summary>();
    expect(none).toMatchObject({
      total: { checks: 0, mismatchRateBps: null, medianPaymentToCheckSeconds: null },
      checkers: [],
      fastestFlagged: [],
    });
    expect((await h.get(`${path}?branchId=${ikBranch}`, manager)).statusCode).toBe(403);
    expect((await h.get(path, checkerA)).statusCode).toBe(403);
    expect((await h.get(`${path}?from=yesterday`, manager)).statusCode).toBe(400);
  });

  it('sends every check to the branch stream on commit (SD-01)', async () => {
    const listener = new pg.Client({ connectionString: inject('db').platformUrl });
    await listener.connect();
    const events: { channel: string; type: string; data: { checkId?: string } }[] = [];
    listener.on('notification', (n) => {
      if (n.payload !== undefined) events.push(JSON.parse(n.payload) as (typeof events)[number]);
    });
    await listener.query(`LISTEN ${NOTIFY_CHANNEL}`);
    try {
      const r = await paid();
      const d = (await lookup(checkerA, { qrPayload: r.qrPayload })).json<Decision>();
      const started = Date.now();
      while (
        events.filter((e) => e.data.checkId === d.checkId).length < 2 &&
        Date.now() - started < 5_000
      )
        await new Promise((resolve) => setTimeout(resolve, 20));
      expect(
        events
          .filter((e) => e.data.checkId === d.checkId)
          .map((e) => `${e.channel.split(':')[0] ?? ''} ${e.type}`)
          .sort(),
      ).toEqual(['branch exit.check_recorded', 'org exit.check_recorded']);
    } finally {
      await listener.end();
    }
  });
});
