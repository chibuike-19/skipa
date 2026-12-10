// Reconciliation (PRD 12.4–12.5, PO-07, PO-08, PY-13, AD §6.8): settlements fetched from Paystack
// per subaccount; every order of a business day matched across receipt, POS sale and settlement
// line, or listed with a cause; items closed by a later run, resolved with a reason, or retried;
// the payout report's Skipa fee equals the fee split by Paystack.
import { randomBytes, randomUUID } from 'node:crypto';

import { addWatDays, startOfWatDay, watDate } from '@skipa/domain/time';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const SUBACCOUNT = `ACCT_recon_${tag}`;
const fx = { org: '', branch: '', device: '', headOfficeId: '', managerId: '' };
let ho: Record<string, string>;
let manager: Record<string, string>;
/** A day whose payouts are late (6 days ago) and one still within 2 business days (yesterday). */
let LATE = '';
let RECENT = '';

type Order = { id: string; orderNumber: string; total: number; fee: number; reference: string };

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

/** `count` paid orders on a WAT day, each with its receipt and its sale posted to the POS. */
async function paidDay(date: string, count: number, prefix: string): Promise<Order[]> {
  const start = new Date(startOfWatDay(date as never).getTime() + 8 * 3_600_000);
  const { rows } = await h.sql.query<{
    id: string;
    order_number: string;
    total: number;
    fee: number;
  }>(
    `WITH g AS (
       SELECT n, $4::timestamptz + n * interval '1 minute' AS paid_at,
              (100000 + n * 100)::bigint AS total
         FROM generate_series(1, $5::int) n),
     o AS (
       INSERT INTO orders (organisation_id, branch_id, device_id, order_number, status, item_count,
                           total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
       SELECT $1, $2, $3, $6 || '-' || n, 'exited', 1, total, 200, total * 2 / 100,
              'k-' || $6 || '-' || n, paid_at FROM g
       RETURNING id, order_number, total_kobo, platform_fee_kobo, paid_at),
     a AS (
       INSERT INTO payment_attempts (order_id, organisation_id, reference, idempotency_key,
                                     channel_requested, amount_kobo, subaccount_code,
                                     transaction_charge_kobo, status, paystack_fees_kobo, paid_at,
                                     channel_paid)
       SELECT id, $1, 'REF-' || order_number, 'a-' || order_number, 'card', total_kobo, $7,
              platform_fee_kobo, 'success', total_kobo * 15 / 1000, paid_at, 'card' FROM o),
     r AS (
       INSERT INTO receipts (order_id, organisation_id, branch_id, receipt_number, exit_token_id,
                             exit_valid_until, dispute_evidence, issued_at)
       SELECT id, $1, $2, 'RC-' || order_number, gen_random_uuid(), paid_at + interval '1 hour',
              '{}'::jsonb, paid_at FROM o),
     p AS (
       INSERT INTO pos_postings (organisation_id, branch_id, kind, source_id, idempotency_key,
                                 payload, status, posted_at, created_at)
       SELECT $1, $2, 'sale', id, 'sale:' || id::text,
              jsonb_build_object('totalKobo', total_kobo, 'receiptNumber', 'RC-' || order_number,
                                 'paidAt', paid_at),
              'posted', paid_at, paid_at FROM o)
     SELECT id, order_number, total_kobo::int AS total, platform_fee_kobo::int AS fee
       FROM o ORDER BY paid_at`,
    [fx.org, fx.branch, fx.device, start, count, `${prefix}-${tag}`, SUBACCOUNT],
  );
  return rows.map((r) => ({
    id: r.id,
    orderNumber: r.order_number,
    total: r.total,
    fee: r.fee,
    reference: `REF-${r.order_number}`,
  }));
}

/** The line Paystack would settle for an order: the store bears the fee, Skipa gets its fee. */
const line = (o: Order) => {
  const fees = Math.floor((o.total * 15) / 1000);
  return {
    reference: o.reference,
    amountKobo: o.total,
    feesKobo: fees,
    split: { skipaShareKobo: o.fee, subaccountShareKobo: o.total - fees - o.fee },
  };
};

type Item = {
  id: string;
  subjectType: string;
  subjectId: string;
  reference?: string;
  amountKobo?: number;
  cause: string;
  status: string;
  receiptOk: boolean;
  posOk: boolean;
  paystackOk: boolean;
};

const items = async (date: string, headers = ho, extra = '') => {
  const res = await h.get(`/v1/store/reconciliation/items?date=${date}${extra}`, headers);
  expect(res.statusCode).toBe(200);
  return res.json<{ data: Item[]; nextCursor: string | null }>();
};

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, `recon-${tag}`);
  fx.org = f.org;
  fx.branch = f.branch;
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active',
       settlement_account_last4 = '4821', settlement_bank_name = 'GTBank' WHERE id = $1`,
    [f.org, SUBACCOUNT],
  );
  fx.device = (
    await one<{ id: string }>(
      `INSERT INTO devices (platform, app_version) VALUES ('web', '1.0.0') RETURNING id`,
    )
  ).id;
  fx.headOfficeId = (await f.user('head_office_admin')).id;
  fx.managerId = (await f.user('store_manager')).id;
  ho = (await staffSession(h.sql, fx.headOfficeId)).headers;
  manager = (await staffSession(h.sql, fx.managerId)).headers;
  const today = watDate(h.clock.now());
  LATE = addWatDays(today, -6);
  RECENT = addWatDays(today, -1);
});

async function superAdmin(kind: string) {
  const user = await one<{ id: string }>(
    `INSERT INTO users (organisation_id, email, name, role, status)
     VALUES (NULL, $1, 'Test super admin', $2, 'active') RETURNING id`,
    [`${kind}.${tag}.${randomUUID().slice(0, 8)}@test.skipa`, kind],
  );
  return (await staffSession(h.sql, user.id, 'admin')).headers;
}

describe('reconciliation (PO-07, PO-08, 12.5)', () => {
  let orders: Order[] = [];

  it('ac-12.5-1: a 500-order day matches every order or lists it with a cause', async () => {
    orders = await paidDay(LATE, 500, 'RCL');
    const o = (i: number) => orders[i - 1] as Order;
    // Problems: 3 sales the POS never took, 1 POS total wrong, 2 never paid out, 1 paid short,
    // 1 with no Skipa share, 1 duplicate charge, 1 refund approved 2 days ago and not recorded,
    // and a payout line Skipa never took.
    await h.sql.query(
      `UPDATE pos_postings SET status = 'dead' WHERE idempotency_key = ANY($1::text[])`,
      [[o(1), o(2), o(3)].map((x) => `sale:${x.id}`)],
    );
    await h.sql.query(
      `UPDATE pos_postings SET payload = jsonb_set(payload, '{totalKobo}', to_jsonb($2::int))
        WHERE idempotency_key = $1`,
      [`sale:${o(4).id}`, o(4).total - 100],
    );
    const settled = orders
      .filter((x) => x !== o(5) && x !== o(6))
      .map((x) =>
        x === o(7)
          ? { ...line(x), amountKobo: x.total - 500 }
          : x === o(8)
            ? { ...line(x), split: { skipaShareKobo: 0, subaccountShareKobo: x.total } }
            : line(x),
      );
    h.paystack.payOut({
      subaccountCode: SUBACCOUNT,
      settlementDate: addWatDays(LATE as never, 1),
      lines: [
        ...settled,
        {
          reference: `UNKNOWN-${tag}`,
          amountKobo: 77_700,
          feesKobo: 0,
          split: { skipaShareKobo: 0, subaccountShareKobo: 77_700 },
        },
      ],
    });
    const dayStart = startOfWatDay(LATE as never);
    await h.sql.query(
      `INSERT INTO stray_charges (organisation_id, order_id, reference, amount_kobo, cause, detected_at)
       VALUES ($1, $2, $3, $4, 'duplicate_charge', $5)`,
      [fx.org, o(9).id, `DUP-${tag}`, o(9).total, new Date(dayStart.getTime() + 12 * 3_600_000)],
    );
    const { id: refundId } = await one<{ id: string }>(
      `INSERT INTO refunds (organisation_id, branch_id, order_id, origin, requested_by_user_id,
         reason, amount_kobo, status, needs_head_office, approved_by, approved_at)
       VALUES ($1, $2, $3, 'store_initiated', $4, 'other', $5, 'approved', false, $4, $6)
       RETURNING id`,
      [
        fx.org,
        fx.branch,
        o(10).id,
        fx.managerId,
        o(10).total,
        new Date(dayStart.getTime() + 15 * 3_600_000),
      ],
    );

    // The hourly fetch stores the settlement and queues the days it covers.
    expect(await h.modules.recon.fetchSettlements()).toEqual({ stored: 1 });
    const stored = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM settlement_lines WHERE organisation_id = $1`,
      [fx.org],
    );
    expect(stored.n).toBe(499);
    const queued = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'recon.daily'
        AND data->>'organisationId' = $1 AND data->>'date' = $2
        AND data->>'trigger' = 'payout_arrived'`,
      [fx.org, LATE],
    );
    expect(queued.n).toBe(1);
    // Fetching again stores nothing new.
    expect(await h.modules.recon.fetchSettlements()).toEqual({ stored: 0 });

    const run = await h.modules.recon.runDaily(fx.org, LATE, 'payout_arrived');
    expect(run).toMatchObject({ orders: 500, matched: 492, newItems: 11, openItems: 11 });

    const page = await items(LATE);
    expect(page.nextCursor).toBeNull();
    expect(page.data.map((i) => i.cause).sort()).toEqual([
      'duplicate_charge',
      'fee_split_mismatch',
      'payout_amount_mismatch',
      'payout_missing',
      'payout_missing',
      'pos_amount_mismatch',
      'pos_missing',
      'pos_missing',
      'pos_missing',
      'refund_not_recorded',
      'unknown_settlement_line',
    ]);
    // Every order is matched or has an item.
    const orderItems = new Set(
      page.data.filter((i) => i.subjectType === 'order').map((i) => i.subjectId),
    );
    expect(orderItems.size + run.matched).toBe(500);
    const missing = page.data.find((i) => i.cause === 'pos_missing' && i.subjectId === o(1).id);
    expect(missing).toMatchObject({
      reference: `RC-${o(1).orderNumber}`,
      amountKobo: o(1).total,
      receiptOk: true,
      posOk: false,
      paystackOk: true,
      status: 'open',
    });
    expect(page.data.find((i) => i.cause === 'refund_not_recorded')?.subjectId).toBe(refundId);

    const days = await h.get(`/v1/store/reconciliation/days?from=${LATE}&to=${LATE}`, ho);
    const sales = orders.reduce((n, x) => n + x.total, 0);
    const fees = orders.reduce((n, x) => n + Math.floor((x.total * 15) / 1000), 0);
    const skipaFee = orders.reduce((n, x) => n + x.fee, 0);
    expect(days.json()).toEqual([
      {
        date: LATE,
        receipts: 500,
        salesKobo: sales,
        posSalesKobo: sales - o(1).total - o(2).total - o(3).total - 100,
        payoutKobo: sales - fees - skipaFee,
        unmatched: 11,
        status: 'mismatch',
      },
    ]);

    const report = (await h.get(`/v1/store/payouts/${LATE}`, ho)).json<{
      salesKobo: number;
      paystackFeesKobo: number;
      skipaFeeKobo: number;
      chargebacksKobo: number;
      payoutKobo: number;
      status: string;
      bankLast4: string;
    }>();
    expect(report).toMatchObject({
      receipts: 500,
      salesKobo: sales,
      paystackFeesKobo: fees,
      skipaFeeKobo: skipaFee,
      chargebacksKobo: 0,
      refundsPaidByStoreKobo: 0,
      status: 'mismatch',
      bankLast4: '4821',
    });
    expect(report.payoutKobo).toBe(sales - fees - report.skipaFeeKobo);

    // Head office is told once; money that does not tie reaches the super admin too.
    const alert = await one<{ code: string; status: string }>(
      `SELECT code, status FROM alerts WHERE dedupe_key = $1`,
      [`recon:${fx.org}:${LATE}`],
    );
    expect(alert).toEqual({ code: 'RECON-003', status: 'open' });
    const platform = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM alerts WHERE dedupe_key = $1 AND status = 'open'`,
      [`recon:${fx.org}:${LATE}:platform`],
    );
    expect(platform.n).toBe(1);

    // A second run for the day raises nothing twice.
    expect(await h.modules.recon.runDaily(fx.org, LATE, 'manual')).toMatchObject({
      newItems: 0,
      openItems: 11,
    });
    const emails = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE recipient_id = $1
         AND template_key = 'recon_items'`,
      [fx.headOfficeId],
    );
    expect(emails.n).toBe(1);
  });

  it('a later payout closes its item; people retry POS items and resolve others with a reason', async () => {
    const o = (i: number) => orders[i - 1] as Order;
    h.paystack.payOut({
      subaccountCode: SUBACCOUNT,
      settlementDate: addWatDays(LATE as never, 2),
      lines: [line(o(5))],
    });
    expect(await h.modules.recon.fetchSettlements()).toEqual({ stored: 1 });
    expect(await h.modules.recon.runDaily(fx.org, LATE, 'payout_arrived')).toMatchObject({
      newItems: 0,
      openItems: 10,
    });
    const all = (await items(LATE)).data;
    const closed = all.find((i) => i.subjectId === o(5).id);
    expect(closed?.status).toBe('resolved');

    // Retry a sale the POS never took: back in the queue now.
    const posItem = all.find((i) => i.cause === 'pos_missing' && i.subjectId === o(1).id);
    if (!posItem) throw new Error('no pos item');
    const retry = await h.post(`/v1/store/reconciliation/items/${posItem.id}/retry`, {}, manager);
    expect(retry.statusCode).toBe(202);
    const posting = await one<{ status: string; next_attempt_at: Date }>(
      `SELECT status, next_attempt_at FROM pos_postings WHERE idempotency_key = $1`,
      [`sale:${o(1).id}`],
    );
    expect(posting.status).toBe('pending');
    const feeItem = all.find((i) => i.cause === 'fee_split_mismatch');
    if (!feeItem) throw new Error('no fee item');
    expect(
      (await h.post(`/v1/store/reconciliation/items/${feeItem.id}/retry`, {}, ho)).statusCode,
    ).toBe(409);

    // Resolve with a reason (12.4): logged; not twice.
    const resolve = (id: string, reason: string, headers = ho) =>
      h.post(`/v1/store/reconciliation/items/${id}/resolve`, { reason }, headers);
    expect((await resolve(feeItem.id, 'too short')).statusCode).toBe(400);
    const done = await resolve(feeItem.id, 'Paystack confirmed the split by email, ref 4471');
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({ id: feeItem.id, status: 'resolved' });
    expect((await resolve(feeItem.id, 'Paystack confirmed the split again')).statusCode).toBe(409);
    const audit = await one<{ reason: string }>(
      `SELECT reason FROM audit.audit_log WHERE action = 'recon.item_resolve' AND target_id = $1`,
      [feeItem.id],
    );
    expect(audit.reason).toBe('Paystack confirmed the split by email, ref 4471');
    // A manual resolution stands on the next run.
    await h.modules.recon.runDaily(fx.org, LATE, 'manual');
    expect((await items(LATE)).data.find((i) => i.id === feeItem.id)?.status).toBe('resolved');

    // Managers act on their branch's items, not on store-wide ones.
    const unknown = all.find((i) => i.cause === 'unknown_settlement_line');
    if (!unknown) throw new Error('no unknown line item');
    expect(
      (await resolve(unknown.id, 'Payment for a till sale, checked', manager)).statusCode,
    ).toBe(403); // resolving is head office's (recon.resolve)
    expect((await items(LATE, manager)).data.some((i) => i.id === unknown.id)).toBe(false);
    expect((await items(LATE, ho, '&status=resolved')).data.map((i) => i.id).sort()).toEqual(
      [closed?.id, feeItem.id].sort(),
    );
  });

  it('ac-12.5-4: a day awaits its payout, then ties with the Skipa fee equal to the split', async () => {
    const recent = await paidDay(RECENT, 20, 'RCR');
    expect(await h.modules.recon.runDaily(fx.org, RECENT, 'schedule')).toMatchObject({
      orders: 20,
      matched: 0,
      newItems: 0,
    });
    const waiting = (
      await h.get(`/v1/store/reconciliation/days?from=${RECENT}&to=${RECENT}`, ho)
    ).json<{ status: string; payoutKobo: number | null }[]>();
    expect(waiting).toEqual([
      expect.objectContaining({ status: 'awaiting_payout', payoutKobo: null }),
    ]);
    expect((await h.get(`/v1/store/payouts/${RECENT}`, ho)).json()).toMatchObject({
      status: 'awaiting_payout',
    });

    h.paystack.payOut({
      subaccountCode: SUBACCOUNT,
      settlementDate: watDate(h.clock.now()),
      lines: recent.map(line),
    });
    await h.modules.recon.fetchSettlements();
    expect(await h.modules.recon.runDaily(fx.org, RECENT, 'payout_arrived')).toMatchObject({
      matched: 20,
      openItems: 0,
    });
    const report = (await h.get(`/v1/store/payouts/${RECENT}`, ho)).json<{
      skipaFeeKobo: number;
      status: string;
    }>();
    const split = await one<{ total: number }>(
      `SELECT sum(skipa_share_kobo)::int AS total FROM settlement_lines
        WHERE reference = ANY($1::text[])`,
      [recent.map((r) => r.reference)],
    );
    expect(report.status).toBe('tied');
    expect(report.skipaFeeKobo).toBe(split.total);
    // Gap 46: the bank and the day Paystack paid it out.
    expect(report).toMatchObject({ bankName: 'GTBank', paidOutOn: watDate(h.clock.now()) });
    const day = (await h.get(`/v1/store/reconciliation/days?from=${RECENT}&to=${RECENT}`, ho)).json<
      { status: string; payoutKobo: number }[]
    >();
    expect(day[0]).toMatchObject({ status: 'matched' });
    expect(day[0]?.payoutKobo).toBeGreaterThan(0);
  });

  it('items name their branch and day; the summary gives the first-time match and fees (gaps 44, 45)', async () => {
    const late = await items(LATE);
    const withBranch = late.data.find((i) => (i as { branchId?: string }).branchId === fx.branch);
    expect(withBranch).toMatchObject({ businessDate: LATE, branchId: fx.branch });
    expect(typeof (withBranch as { branchName?: string }).branchName).toBe('string');

    const expected = await one<{ orders: number; with_items: number; fees: number }>(
      `SELECT (SELECT count(*)::int FROM orders WHERE organisation_id = $1
                 AND status NOT IN ('created', 'pending', 'failed')
                 AND paid_at >= $2::timestamptz - interval '30 days') AS orders,
              (SELECT count(DISTINCT subject_id)::int FROM reconciliation_items
                WHERE organisation_id = $1 AND subject_type = 'order') AS with_items,
              (SELECT coalesce(sum(skipa_fee_kobo), 0)::int FROM payout_reports
                WHERE organisation_id = $1 AND business_date >= $3::date) AS fees`,
      [fx.org, h.clock.now(), `${watDate(h.clock.now()).slice(0, 7)}-01`],
    );
    const summary = (await h.get('/v1/store/reconciliation/summary', ho)).json<{
      orders: number;
      matchedFirstTime: number;
      matchedFirstTimeBps: number;
      openItems: number;
      skipaFeesThisMonthKobo: number | null;
    }>();
    expect(summary.orders).toBe(expected.orders);
    expect(summary.matchedFirstTime).toBe(expected.orders - expected.with_items);
    expect(summary.matchedFirstTimeBps).toBe(
      Math.floor(((expected.orders - expected.with_items) * 10_000) / expected.orders),
    );
    expect(summary.skipaFeesThisMonthKobo).toBe(expected.fees);
    const forManager = (await h.get('/v1/store/reconciliation/summary', manager)).json<{
      skipaFeesThisMonthKobo: number | null;
    }>();
    expect(forManager.skipaFeesThisMonthKobo).toBeNull();
    expect((await h.get(`/v1/store/payouts/not-a-date`, ho)).statusCode).toBe(400);
  });

  it('the super admin lists unmatched items across stores and runs a day again (gaps 88, 89)', async () => {
    const support = await superAdmin('support_agent');
    const admin = await superAdmin('super_admin');
    const open = await h.get(
      `/v1/admin/reconciliation/items?organisationId=${fx.org}&status=open`,
      support,
    );
    expect(open.statusCode).toBe(200);
    const data = open.json<{ data: { status: string; organisationId: string }[] }>().data;
    expect(data.length).toBeGreaterThan(0);
    expect(data.every((i) => i.status === 'open' && i.organisationId === fx.org)).toBe(true);
    expect(data[0]).toMatchObject({ storeName: expect.any(String) as string });
    expect((await h.get('/v1/admin/reconciliation/items', ho)).statusCode).toBe(403);

    await h.sql.query(`DELETE FROM pgboss.job WHERE name = 'recon.daily'`);
    const run = (body: unknown, headers = admin) =>
      h.post('/v1/admin/reconciliation/run', body, headers);
    expect((await run({ date: LATE, organisationId: fx.org }, support)).statusCode).toBe(403);
    expect((await run({ date: watDate(h.clock.now()) })).statusCode).toBe(400);
    const queued = await run({ date: LATE, organisationId: fx.org });
    expect(queued.statusCode).toBe(202);
    expect(queued.json()).toEqual({ date: LATE, queued: 1 });
    const job = await one<{ trigger: string }>(
      `SELECT data->>'trigger' AS trigger FROM pgboss.job WHERE name = 'recon.daily'
        AND data->>'organisationId' = $1 AND data->>'date' = $2`,
      [fx.org, LATE],
    );
    expect(job.trigger).toBe('manual');
    const audit = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'recon.run' AND organisation_id = $1`,
      [fx.org],
    );
    expect(audit.n).toBe(1);
    // Every store with sales or a payout that day.
    expect((await run({ date: LATE })).json<{ queued: number }>().queued).toBeGreaterThan(0);
  });

  it('the 02:00 run queues yesterday and days still open; a failed fetch raises RECON-001', async () => {
    await h.sql.query(`DELETE FROM pgboss.job WHERE name = 'recon.daily'`);
    await h.modules.recon.scheduleDaily();
    const { rows } = await h.sql.query<{ date: string }>(
      `SELECT data->>'date' AS date FROM pgboss.job WHERE name = 'recon.daily'
        AND data->>'organisationId' = $1 ORDER BY 1`,
      [fx.org],
    );
    expect(rows.map((r) => r.date)).toEqual([LATE, RECENT]);

    h.paystack.failNextSettlements();
    await h.modules.recon.fetchSettlements();
    const alerts = await h.sql.query<{ code: string }>(
      `SELECT code FROM alerts WHERE status = 'open' AND code = 'RECON-001'`,
    );
    expect(alerts.rows.length).toBeGreaterThan(0);
    expect(h.logs.some((l) => l.event === 'recon.settlement_fetch_failed')).toBe(true);

    // The next fetch works: the alert closes. (Other test files' stores share the database, so
    // the simulated failure may have hit one of theirs: check the alert that was raised.)
    const raised = await h.sql.query<{ id: string }>(
      `SELECT id FROM alerts WHERE status = 'open' AND code = 'RECON-001'`,
    );
    await h.modules.recon.fetchSettlements();
    const after = await h.sql.query<{ status: string }>(
      `SELECT status FROM alerts WHERE id = ANY($1::uuid[])`,
      [raised.rows.map((r) => r.id)],
    );
    expect(after.rows.map((r) => r.status)).toEqual(raised.rows.map(() => 'resolved'));
  });

  it('the payout report is 404 before any run, and items are scoped to the organisation', async () => {
    const other = await staffFixture(h.sql, `recon-other-${tag}`);
    const otherHo = (await staffSession(h.sql, (await other.user('head_office_admin')).id)).headers;
    expect((await h.get(`/v1/store/payouts/${LATE}`, otherHo)).statusCode).toBe(404);
    expect((await items(LATE, otherHo)).data).toEqual([]);
    const someItem = (await items(LATE)).data[0];
    expect(
      (
        await h.post(
          `/v1/store/reconciliation/items/${someItem?.id ?? randomUUID()}/resolve`,
          { reason: 'not my store, should never work' },
          otherHo,
        )
      ).statusCode,
    ).toBe(404);
  });

  describe('monthly billing (SA-08)', () => {
    it("ac-SA-08: the month's fee is checked against the Paystack split, and the super admin sees it", async () => {
      const o8 = orders[7] as Order;
      const month = `${addWatDays(LATE as never, 1).slice(0, 7)}-01`;
      const result = await h.modules.recon.billMonth(month);
      expect(result.month).toBe(month);
      const row = await one<{
        settled_sales_kobo: string;
        fee_rate_bps: number;
        fee_expected_kobo: string;
        fee_split_by_paystack_kobo: string;
        status: string;
      }>(
        `SELECT settled_sales_kobo, fee_rate_bps, fee_expected_kobo, fee_split_by_paystack_kobo, status
         FROM billing_statements WHERE organisation_id = $1 AND month = $2`,
        [fx.org, month],
      );
      // One payment carried no Skipa share: the month does not match, by exactly its fee.
      expect(row.status).toBe('mismatch');
      expect(row.fee_rate_bps).toBe(200);
      expect(Number(row.fee_expected_kobo) - Number(row.fee_split_by_paystack_kobo)).toBe(o8.fee);
      const alert = await one<{ status: string }>(
        `SELECT status FROM alerts WHERE dedupe_key = $1`,
        [`RECON-005:${fx.org}:${month}`],
      );
      expect(alert.status).toBe('open');

      // Running again keeps one statement.
      await h.modules.recon.billMonth(month);
      const count = await one<{ n: number }>(
        `SELECT count(*)::int AS n FROM billing_statements WHERE organisation_id = $1 AND month = $2`,
        [fx.org, month],
      );
      expect(count.n).toBe(1);

      const admin = (
        await staffSession(
          h.sql,
          (
            await one<{ id: string }>(
              `INSERT INTO users (organisation_id, email, name, role, status)
             VALUES (NULL, $1, 'Test super admin', 'super_admin', 'active') RETURNING id`,
              [`super.${tag}@test.skipa`],
            )
          ).id,
          'admin',
        )
      ).headers;
      const list = await h.get(`/v1/admin/billing?month=${month.slice(0, 7)}`, admin);
      expect(list.statusCode).toBe(200);
      expect(
        list.json<{ organisationId: string }[]>().find((s) => s.organisationId === fx.org),
      ).toMatchObject({
        storeName: `Org recon-${tag}`,
        month,
        feeRateBps: 200,
        status: 'mismatch',
      });
      expect((await h.get(`/v1/admin/billing?month=2026-13`, admin)).statusCode).toBe(400);
      expect((await h.get(`/v1/admin/billing`, ho)).statusCode).toBe(403);
    });
  });
});
