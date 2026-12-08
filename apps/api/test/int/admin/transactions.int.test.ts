// Transactions (11.1, 11.3, SA-06, SD-02, SD-05, CS-01, ST-09, SH-30, PO-07): receipt lists for a
// store (branch-scoped) and the super admin; the full trace of one sale; a store's registered
// shoppers with their stars; the stores a shopper visited; and the super admin's reconciliation day
// with one row per store.
import { createHash, randomBytes } from 'node:crypto';

import { watDate } from '@skipa/domain/time';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const fx = {
  org: '',
  lk: '',
  ik: '',
  shopper: '',
  order: '',
  receipt: '',
  ikReceipt: '',
  checker: '',
};
let ho: Record<string, string>;
let manager: Record<string, string>;
let admin: Record<string, string>;
let otherHo: Record<string, string>;
let shopper: Record<string, string>;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}
const id = async (sql: string, params: unknown[] = []) =>
  (await one<{ id: string }>(sql, params)).id;

/** A paid, exited sale with its receipt, payment, history, POS sale and exit check. */
async function sale(branch: string, n: number, total: number, withShopper: boolean) {
  const device = await id(
    `INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`,
  );
  const product = await id(
    `INSERT INTO products (organisation_id, pos_product_id, name) VALUES ($1, $2, 'Rice 5kg') RETURNING id`,
    [fx.org, `P-${tag}-${String(n)}`],
  );
  const orderNumber = `TX-${tag}-${String(n)}`;
  const order = await id(
    `INSERT INTO orders (organisation_id, branch_id, device_id, shopper_id, order_number, status,
       item_count, total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at, exited_at)
     VALUES ($1, $2, $3, $4, $5, 'exited', 1, $6, 0, 0, $5, now(), now()) RETURNING id`,
    [fx.org, branch, device, withShopper ? fx.shopper : null, orderNumber, total],
  );
  await h.sql.query(
    `INSERT INTO order_items (order_id, organisation_id, product_id, name, category_name, check_level,
       extra_checks, unit_price_kobo, quantity, line_total_kobo, weight_grams)
     VALUES ($1, $2, $3, 'Rice 5kg', 'Groceries', 'standard', false, $4, 1, $4, 5000)`,
    [order, fx.org, product, total],
  );
  const receipt = await id(
    `INSERT INTO receipts (order_id, organisation_id, branch_id, receipt_number, exit_token_id,
       exit_valid_until, dispute_evidence, exit_token_used_at)
     VALUES ($1, $2, $3, $4, gen_random_uuid(), now() + interval '1 hour', '{}', now()) RETURNING id`,
    [order, fx.org, branch, `R${tag}-${String(n)}`],
  );
  await h.sql.query(
    `INSERT INTO payment_attempts (order_id, organisation_id, reference, idempotency_key,
       channel_requested, channel_paid, amount_kobo, subaccount_code, transaction_charge_kobo, status,
       paystack_fees_kobo, card_bin, card_last4)
     VALUES ($1, $2, $3, $3, 'card', 'card', $4, 'ACCT_x', 0, 'success', 1500, '539983', '4081')`,
    [order, fx.org, `REF-${orderNumber}`, total],
  );
  for (const [from, to, actor] of [
    [null, 'created', 'shopper'],
    ['created', 'pending', 'shopper'],
    ['pending', 'paid', 'paystack'],
    ['paid', 'exited', 'user'],
  ] as const)
    await h.sql.query(
      `INSERT INTO order_status_history (order_id, organisation_id, from_status, to_status, actor_type,
         actor_id, request_id) VALUES ($1, $2, $3, $4, $5, $6, 'req-' || $4)`,
      [order, fx.org, from, to, actor, actor === 'user' ? fx.checker : null],
    );
  await h.sql.query(
    `INSERT INTO pos_postings (organisation_id, branch_id, kind, source_id, idempotency_key, payload,
       status, pos_reference, posted_at)
     VALUES ($1, $2, 'sale', $3, $4, '{"totalKobo": 1}', 'posted', 'POS-77', now())`,
    [fx.org, branch, order, `sale:${order}`],
  );
  await h.sql.query(
    `INSERT INTO exit_checks (organisation_id, branch_id, order_id, receipt_id, checker_user_id,
       lookup_method, lookup_value_masked, decision, result, completed_at)
     VALUES ($1, $2, $3, $4, $5, 'qr', 'R•••', 'clear', 'clear', now())`,
    [fx.org, branch, order, receipt, fx.checker],
  );
  return { order, receipt };
}

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, `tx-${tag}`);
  fx.org = f.org;
  fx.lk = f.branch;
  fx.ik = await id(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
     VALUES ($1, 'IK', 'Ikeja', '1 Street', 'Ikeja', 'live') RETURNING id`,
    [f.org],
  );
  fx.checker = (await f.user('exit_checker')).id;
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  manager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;
  admin = (
    await staffSession(
      h.sql,
      await id(
        `INSERT INTO users (organisation_id, email, name, role, status)
       VALUES (NULL, $1, 'Ola Admin', 'super_admin', 'active') RETURNING id`,
        [`admin.tx.${tag}@skipa.test`],
      ),
      'admin',
    )
  ).headers;
  const other = await staffFixture(h.sql, `tx-other-${tag}`);
  otherHo = (await staffSession(h.sql, (await other.user('head_office_admin')).id)).headers;

  const phone = `+234805${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`;
  fx.shopper = await id(
    `INSERT INTO pii.shoppers (phone_hmac, phone_enc, phone_masked, name)
     VALUES ($1, $2, '+234805 *** 0000', 'Chidi Emeka Okafor') RETURNING id`,
    [h.crypto.lookupKey('phone', phone), h.crypto.encrypt(phone, 'pii.shoppers.phone')],
  );
  const first = await sale(fx.lk, 1, 250_000, true);
  fx.order = first.order;
  fx.receipt = first.receipt;
  await sale(fx.lk, 2, 90_000, true);
  fx.ikReceipt = (await sale(fx.ik, 3, 40_000, false)).receipt;
  await h.sql.query(
    `INSERT INTO star_ledger (shopper_id, organisation_id, order_id, delta, reason, rule_version,
       award_date_wat) VALUES ($1, $2, $3, 3, 'visit', 1, current_date)`,
    [fx.shopper, fx.org, fx.order],
  );
  await h.sql.query(
    `INSERT INTO payout_reports (organisation_id, business_date, receipts_count, sales_kobo,
       paystack_fees_kobo, skipa_fee_kobo, chargebacks_kobo, payout_kobo, refunds_paid_by_store_kobo, status)
     VALUES ($1, $2::date, 3, 380000, 4500, 0, 0, 375500, 0, 'tied')`,
    [fx.org, watDate(h.clock.now())],
  );
  const token = randomBytes(32).toString('base64url');
  await h.sql.query(
    `INSERT INTO sessions (token_hash, subject_type, subject_id, surface, idle_timeout_seconds,
       absolute_expires_at) VALUES ($1, 'shopper', $2, 'shopper', 3600, now() + interval '1 day')`,
    [createHash('sha256').update(token).digest(), fx.shopper],
  );
  shopper = { authorization: `Bearer ${token}`, 'x-skipa-client': 'shopper/1.0.0' };
});

type Page = {
  data: {
    id: string;
    receiptNumber: string;
    totalKobo: number;
    channel?: string;
    orderId?: string;
    exitResult?: string | null;
    shopperLabel?: string;
  }[];
  nextCursor: string | null;
  totals?: { count: number; totalKobo: number };
};

describe('receipt lists (SD-05, 11.1)', () => {
  it('a store sees its receipts, a manager only their branches, with filters and pages', async () => {
    const all = (await h.get('/v1/store/receipts', ho)).json<Page>();
    expect(all.data.map((r) => r.receiptNumber).sort()).toEqual([
      `R${tag}-1`,
      `R${tag}-2`,
      `R${tag}-3`,
    ]);
    expect(all.data[0]).toMatchObject({ channel: 'card', storeName: `Org tx-${tag}` });
    // Gaps 39, 41, 81 and the shopper label (lead, 7 Dec 2026).
    expect(all.totals).toEqual({ count: 3, totalKobo: 380_000 });
    const byNumber = (page: Page, n: number) =>
      page.data.find((r) => r.receiptNumber === `R${tag}-${String(n)}`);
    expect(byNumber(all, 1)).toMatchObject({
      orderId: fx.order,
      exitResult: 'clear',
      shopperLabel: 'Shopper · 805 *** 0000',
    });
    expect(byNumber(all, 3)?.shopperLabel).toBe('Guest');
    // Once the shopper shares their profile with this store, staff see first name and initial.
    await h.sql.query(
      `INSERT INTO pii.consents (shopper_id, kind, organisation_id, notice_version, granted)
       VALUES ($1, 'store_profile_sharing', $2, 'v1', true)`,
      [fx.shopper, fx.org],
    );
    expect(byNumber((await h.get('/v1/store/receipts', ho)).json<Page>(), 1)?.shopperLabel).toBe(
      'Chidi O.',
    );
    await h.sql.query(
      `INSERT INTO pii.consents (shopper_id, kind, organisation_id, notice_version, granted)
       VALUES ($1, 'store_profile_sharing', $2, 'v1', false)`,
      [fx.shopper, fx.org],
    );
    expect(byNumber((await h.get('/v1/store/receipts', ho)).json<Page>(), 1)?.shopperLabel).toBe(
      'Shopper · 805 *** 0000',
    );
    // The super admin's list carries no label (RB-05 masks personal data there).
    expect(
      (await h.get('/v1/admin/transactions', admin))
        .json<Page>()
        .data.some((r) => r.shopperLabel !== undefined),
    ).toBe(false);
    const mine = (await h.get('/v1/store/receipts', manager)).json<Page>();
    expect(mine.data.map((r) => r.receiptNumber).sort()).toEqual([`R${tag}-1`, `R${tag}-2`]);
    expect((await h.get(`/v1/store/receipts?branchId=${fx.ik}`, manager)).statusCode).toBe(403);
    expect(
      (await h.get('/v1/store/receipts?minKobo=100000', ho))
        .json<Page>()
        .data.map((r) => r.totalKobo),
    ).toEqual([250_000]);
    expect((await h.get(`/v1/store/receipts?q=R${tag}-2`, ho)).json<Page>().data).toHaveLength(1);
    // Gap 40 (lead, 8 Dec 2026): one box also finds an amount, and the last 4 digits of the phone.
    const found = async (q: string, headers = ho) =>
      (await h.get(`/v1/store/receipts?q=${encodeURIComponent(q)}`, headers))
        .json<Page>()
        .data.map((r) => r.receiptNumber)
        .sort();
    expect(await found('900')).toEqual([`R${tag}-2`]);
    expect(await found('₦2,500')).toEqual([`R${tag}-1`]);
    expect(await found('400.00')).toEqual([`R${tag}-3`]);
    expect(await found('0000')).toEqual([`R${tag}-1`, `R${tag}-2`]);
    expect(await found('1234')).toEqual([]);
    expect(await found('0000', otherHo)).toEqual([]);
    // Within the manager's branches only; a guest's receipt has no phone to match.
    expect(await found('0000', manager)).toEqual([`R${tag}-1`, `R${tag}-2`]);

    const first = (await h.get('/v1/store/receipts?limit=2', ho)).json<Page>();
    expect(first.data).toHaveLength(2);
    const second = (
      await h.get(`/v1/store/receipts?limit=2&cursor=${first.nextCursor ?? ''}`, ho)
    ).json<Page>();
    expect(second.data).toHaveLength(1);
    expect(second.totals).toBeUndefined();
    expect(second.nextCursor).toBeNull();
    expect((await h.get('/v1/store/receipts', otherHo)).json<Page>().data).toEqual([]);
  });

  it('the super admin lists every store, filtered by store', async () => {
    const res = await h.get(`/v1/admin/transactions?organisationId=${fx.org}`, admin);
    expect(res.statusCode).toBe(200);
    expect(res.json<Page>().data).toHaveLength(3);
    expect((await h.get('/v1/admin/transactions', ho)).statusCode).toBe(403);
  });
});

describe('transaction list and trace detail (gaps 82, 83)', () => {
  it('shows a second charge, the POS posting, the check-in, cart, request and payout batch', async () => {
    type Item = {
      receiptNumber: string;
      paymentState: string;
      posPostingStatus: string;
      posAttempts: number;
    };
    const [second] = (
      await h.sql.query<{ id: string; attempt: string }>(
        `SELECT o.id, a.id AS attempt FROM orders o JOIN payment_attempts a ON a.order_id = o.id
          WHERE o.order_number = $1`,
        [`TX-${tag}-2`],
      )
    ).rows;
    await h.sql.query(
      `INSERT INTO stray_charges (organisation_id, order_id, payment_attempt_id, reference,
         amount_kobo, cause, detected_at)
       VALUES ($1, $2, $3, $4, 90000, 'duplicate_charge', now())`,
      [fx.org, second?.id, second?.attempt, `STRAY-${tag}`],
    );
    await h.sql.query(
      `UPDATE pos_postings SET status = 'failed', attempts = 5 WHERE idempotency_key = $1`,
      [`sale:${second?.id ?? ''}`],
    );
    const list = (await h.get(`/v1/admin/transactions?organisationId=${fx.org}`, admin)).json<{
      data: Item[];
    }>().data;
    const item = (n: number) => list.find((r) => r.receiptNumber === `R${tag}-${String(n)}`);
    expect(item(1)).toMatchObject({
      paymentState: 'confirmed',
      posPostingStatus: 'posted',
      posAttempts: 0,
    });
    expect(item(2)).toMatchObject({
      paymentState: 'charged_twice',
      posPostingStatus: 'failed',
      posAttempts: 5,
    });
    expect(
      (await h.get(`/v1/admin/transactions?organisationId=${fx.org}&channel=ussd`, admin)).json<{
        data: unknown[];
      }>().data,
    ).toEqual([]);
    expect(
      (await h.get(`/v1/admin/transactions?organisationId=${fx.org}&channel=fax`, admin))
        .statusCode,
    ).toBe(400);

    // The sale's check-in, its request ID, and the Paystack payout it went out in.
    const device = await id(
      `INSERT INTO devices (platform, app_version, browser) VALUES ('web', '2.1', 'chrome') RETURNING id`,
    );
    const session = await id(
      `INSERT INTO shopping_sessions (organisation_id, branch_id, device_id, entry_point, status,
         started_at, last_activity_at)
       VALUES ($1, $2, $3, 'store_qr', 'paid', now() - interval '12 minutes', now()) RETURNING id`,
      [fx.org, fx.lk, device],
    );
    await h.sql.query(`UPDATE orders SET session_id = $1, created_at = now() WHERE id = $2`, [
      session,
      fx.order,
    ]);
    const settlement = await id(
      `INSERT INTO paystack_settlements (organisation_id, paystack_settlement_id, subaccount_code,
         settlement_date, total_amount_kobo, total_fees_kobo, status, raw)
       VALUES ($1, $2, 'ACCT_x', $3::date, 900000, 0, 'success', '{}') RETURNING id`,
      [fx.org, Math.floor(Math.random() * 1e12), watDate(h.clock.now())],
    );
    await h.sql.query(`UPDATE payout_reports SET settlement_id = $1 WHERE organisation_id = $2`, [
      settlement,
      fx.org,
    ]);
    const trace = (await h.get(`/v1/admin/orders/${fx.order}/trace`, admin)).json<{
      requestId: string;
      checkIn: unknown;
      cart: unknown;
      timeline: { requestId: string | null }[];
      payout: unknown;
    }>();
    expect(trace.requestId).toBe('req-created');
    expect(trace.checkIn).toMatchObject({
      branchName: expect.any(String) as string,
      entryPoint: 'store_qr',
      device: 'web · chrome',
      appVersion: '2.1',
    });
    expect(trace.cart).toEqual({ items: 1, minutes: 12 });
    expect(trace.timeline[0]?.requestId).toBe('req-created');
    expect(trace.payout).toMatchObject({
      payoutKobo: 375_500,
      batchKobo: 900_000,
      settledOn: watDate(h.clock.now()),
    });
  });
});

describe('traces (11.3, SA-06, SD-02, CS-01)', () => {
  it('shows the whole sale: receipt, history, payment, exit, POS and payout', async () => {
    const res = await h.get(`/v1/store/receipts/${fx.receipt}`, manager);
    expect(res.statusCode).toBe(200);
    const trace = res.json<{
      receipt: { receiptNumber: string; exit: { qrPayload: string | null } };
      order: { id: string; status: string };
      timeline: { label: string; actor: string }[];
      payment: { reference: string; cardLast4: string; paystackFeesKobo: number };
      exitChecks: unknown[];
      posPosting: { status: string; posReference: string };
      refund: unknown;
      disputes: unknown[];
      payout: { payoutKobo: number };
    }>();
    expect(trace.receipt.receiptNumber).toBe(`R${tag}-1`);
    expect(trace.receipt.exit.qrPayload).toBeNull();
    expect(trace.order).toMatchObject({ id: fx.order, status: 'exited' });
    expect(trace.timeline.map((t) => t.label)).toEqual([
      'Order created',
      'Payment started',
      'Paid',
      'Walked out',
    ]);
    expect(trace.timeline[3]?.actor).toBe('Test exit_checker');
    expect(trace.payment).toMatchObject({
      reference: `REF-TX-${tag}-1`,
      cardLast4: '4081',
      paystackFeesKobo: 1500,
    });
    expect(trace.exitChecks).toHaveLength(1);
    expect(trace.posPosting).toMatchObject({ status: 'posted', posReference: 'POS-77' });
    expect(trace.refund).toBeNull();
    expect(trace.disputes).toEqual([]);
    expect(trace.payout).toMatchObject({ payoutKobo: 375_500 });

    expect((await h.get(`/v1/store/receipts/${fx.ikReceipt}`, manager)).statusCode).toBe(404);
    expect((await h.get(`/v1/store/receipts/${fx.receipt}`, otherHo)).statusCode).toBe(404);
    const adminTrace = await h.get(`/v1/admin/orders/${fx.order}/trace`, admin);
    expect(adminTrace.statusCode).toBe(200);
    expect(
      (await h.get('/v1/admin/orders/00000000-0000-4000-8000-000000000000/trace', admin))
        .statusCode,
    ).toBe(404);
  });
});

describe('shoppers (ST-09, SH-30)', () => {
  it('a store sees its registered shoppers by first name and initial, with their stars there', async () => {
    const res = (await h.get('/v1/store/shoppers', ho)).json<{
      data: { shopperRef: string; name: string; visits: number; stars: number }[];
    }>();
    expect(res.data).toEqual([expect.objectContaining({ name: 'Chidi O.', visits: 2, stars: 3 })]);
    expect(res.data[0]?.shopperRef).toMatch(/^S-[0-9A-F]{8}$/);
    expect(
      (await h.get('/v1/store/shoppers?starRange=0-2', ho)).json<{ data: unknown[] }>().data,
    ).toEqual([]);
    expect(
      (await h.get('/v1/store/shoppers?starRange=3+', ho)).json<{ data: unknown[] }>().data,
    ).toHaveLength(1);
    expect((await h.get('/v1/store/shoppers?starRange=lots', ho)).statusCode).toBe(400);
  });

  it('gives the page’s figures and stars chart, and filters by branch (gaps 64–66)', async () => {
    const res = (await h.get('/v1/store/shoppers', ho)).json<{
      summary: {
        shoppers: number;
        newThisWeek: number;
        repeat30dPct: number | null;
        starsIssuedThisMonth: number;
        avgVisits90d: number | null;
        byStars: { range: string; shoppers: number }[];
      };
    }>();
    expect(res.summary).toEqual({
      shoppers: 1,
      newThisWeek: 1,
      repeat30dPct: 100,
      starsIssuedThisMonth: 3,
      avgVisits90d: 2,
      byStars: [
        { range: '0-4', shoppers: 1 },
        { range: '5-9', shoppers: 0 },
        { range: '10-19', shoppers: 0 },
        { range: '20+', shoppers: 0 },
      ],
    });
    // Every range can be passed back as the filter.
    for (const b of res.summary.byStars)
      expect(
        (await h.get(`/v1/store/shoppers?starRange=${encodeURIComponent(b.range)}`, ho)).statusCode,
      ).toBe(200);
    const ik = (await h.get(`/v1/store/shoppers?branchId=${fx.ik}`, ho)).json<{
      data: unknown[];
      summary: { shoppers: number };
    }>();
    expect(ik.data).toEqual([]);
    expect(ik.summary.shoppers).toBe(0);
    expect((await h.get(`/v1/store/shoppers?branchId=${fx.ik}`, manager)).statusCode).toBe(403);
  });

  it('a shopper sees the stores they paid at', async () => {
    const res = await h.get('/v1/me/visited-stores', shopper);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      expect.objectContaining({
        organisationId: fx.org,
        storeName: `Org tx-${tag}`,
        lastBranchId: fx.lk,
      }),
    ]);
  });
});

describe('reconciliation across stores (11.1, PO-07)', () => {
  it('lists each store’s day with which store it is', async () => {
    const res = await h.get(`/v1/admin/reconciliation?date=${watDate(h.clock.now())}`, admin);
    expect(res.statusCode).toBe(200);
    expect(
      res.json<{ organisationId: string }[]>().find((d) => d.organisationId === fx.org),
    ).toMatchObject({
      storeName: `Org tx-${tag}`,
      receipts: 3,
      salesKobo: 380_000,
      payoutKobo: 375_500,
      status: 'matched',
    });
  });
});
