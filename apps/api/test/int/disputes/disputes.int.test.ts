// Chargebacks (PY-09, AD-09, M4 AC): every test chargeback gets an evidence response without
// manual action; late evidence alerts (PAY-012) at 2 h and critically with under 8 h left; a lost
// chargeback records what the store owes, debits Skipa's reserve and posts to the POS; a won one
// only closes. The dispute's state always comes from Paystack, never from the webhook body.
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';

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
let product = '';
let headOfficeEmail = '';
const ids = { manager: '', superAdmin: '', otherManager: '' };
const PRICE = 1_250_000; // ₦12,500

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}
const dev = (device: string) => ({ 'x-skipa-device': device });
const key = () => ({ 'idempotency-key': randomUUID() });

interface Dispute {
  id: string;
  orderId: string;
  orderNumber?: string;
  amountKobo: number;
  status: string;
  dueAt: string;
  evidenceSubmittedAt: string | null;
  liability?: string;
}

async function paid() {
  await h.sql.query(
    `INSERT INTO random_check_blocks (branch_id, organisation_id, rate_pct, block_size,
       selected_positions, next_position)
     VALUES ($1, $2, 5, 40, '{38,39}', 0)
     ON CONFLICT (branch_id) DO UPDATE SET selected_positions = '{38,39}', next_position = 0`,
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
      items: [{ productId: product, quantity: 1, expectedUnitPriceKobo: PRICE }],
    },
    { ...dev(device), ...key() },
  );
  const orderId = created.json<{ id: string }>().id;
  const pay = await h.post(
    `/v1/orders/${orderId}/payment-attempts`,
    { channel: 'card' },
    { ...dev(device), ...key() },
  );
  const { attemptId, reference } = pay.json<{ attemptId: string; reference: string }>();
  h.paystack.settle(reference, 'success', { amountKobo: PRICE });
  expect(await h.modules.payments.confirmations.verifyAttempt(attemptId)).toBe('paid');
  return { device, orderId, reference };
}

function webhook(body: object) {
  const raw = JSON.stringify(body);
  return h.app.inject({
    method: 'POST',
    url: '/v1/webhooks/paystack',
    headers: {
      'content-type': 'application/json',
      'x-paystack-signature': createHmac('sha512', h.paystack.webhookSecret)
        .update(raw)
        .digest('hex'),
    },
    payload: raw,
  });
}

/** Paystack sends the event; the stored event is processed as the job would. */
async function disputeEvent(event: string, paystackId: number, reference: string, status: string) {
  // The body is deliberately thin and wrong about the amount: state must come from Paystack.
  const res = await webhook({
    event,
    data: {
      id: paystackId,
      status,
      refund_amount: 1,
      transaction: { reference, customer: { email: 'real.person@example.com' } },
      customer: { id: 1, email: 'real.person@example.com', first_name: 'Real' },
      messages: [{ body: 'my name is Real Person' }],
    },
  });
  expect(res.statusCode).toBe(200);
  const { rows } = await h.sql.query<{ id: string }>(
    `SELECT id FROM paystack_events WHERE reference = $1 AND processed_at IS NULL`,
    [reference],
  );
  for (const r of rows) await h.modules.payments.processWebhook(r.id);
}

const disputeOf = (orderId: string) =>
  one<{
    id: string;
    status: string;
    amount_kobo: string;
    evidence_submitted_at: Date | null;
    evidence_files: { sha256: string; bytes: number }[];
  }>(
    `SELECT id, status, amount_kobo, evidence_submitted_at, evidence_files FROM disputes
      WHERE order_id = $1`,
    [orderId],
  );
const orderStatus = async (orderId: string) =>
  (await one<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId])).status;
/** A session started now on the test clock (other tests move the clock past idle timeouts). */
async function signedIn(userId: string, surface: 'store' | 'admin') {
  const { headers } = await staffSession(h.sql, userId, surface);
  await h.sql.query(
    `UPDATE sessions SET last_seen_at = $2, absolute_expires_at = $2::timestamptz + interval '1 day'
      WHERE subject_id = $1`,
    [userId, h.clock.now()],
  );
  return headers;
}

const reserveBalance = async () =>
  Number(
    (
      await one<{ b: string }>(
        `SELECT coalesce(sum(amount_kobo), 0) AS b FROM chargeback_reserve_ledger`,
      )
    ).b,
  );

beforeAll(async () => {
  h = await identityHarness();
  fx = await staffFixture(h.sql, `disputes-${tag}`);
  await h.sql.query(
    `UPDATE organisations SET paystack_subaccount_code = $2, paystack_subaccount_status = 'active'
      WHERE id = $1`,
    [fx.org, `ACCT_${tag}`],
  );
  await h.sql.query(
    `UPDATE branches SET skipa_enabled = true, phone = '+2348000000001' WHERE id = $1`,
    [fx.branch],
  );
  qrCode = `QR-LK-${String.fromCharCode(65 + randomInt(0, 26))}DS-${String(randomInt(10, 99))}`;
  await h.sql.query(
    `INSERT INTO qr_codes (organisation_id, branch_id, code, location_label)
     VALUES ($1, $2, $3, 'Main entrance')`,
    [fx.org, fx.branch, qrCode],
  );
  const { id: cat } = await one<{ id: string }>(
    `INSERT INTO categories (organisation_id, kind, name, check_level, check_level_floor)
     VALUES ($1, 'custom', $2, 'standard', 'standard') RETURNING id`,
    [fx.org, `Home ${tag}`],
  );
  await h.sql.query(
    `INSERT INTO branch_categories (branch_id, category_id, organisation_id, active)
     VALUES ($1, $2, $3, true)`,
    [fx.branch, cat, fx.org],
  );
  ({ id: product } = await one<{ id: string }>(
    `INSERT INTO products (organisation_id, pos_product_id, barcode, name, category_id,
       weight_grams)
     VALUES ($1, $2, $3, 'Blender', $4, 2000) RETURNING id`,
    [fx.org, `P-${randomUUID()}`, `615${String(randomInt(0, 1e9)).padStart(10, '0')}`, cat],
  ));
  await h.sql.query(
    `INSERT INTO branch_products (branch_id, product_id, organisation_id, price_kobo, stock_qty,
       price_synced_at)
     VALUES ($1, $2, $3, $4, 10, now())`,
    [fx.branch, product, fx.org, PRICE],
  );
  ids.manager = (await fx.user('store_manager')).id;
  headOfficeEmail = (await fx.user('head_office_admin')).email;
  ids.superAdmin = (await fx.user('super_admin', 'active', null)).id;
  const other = await staffFixture(h.sql, `disputes-other-${tag}`);
  ids.otherManager = (await other.user('store_manager')).id;
});

describe('a chargeback is answered automatically (PY-09)', () => {
  it('ac-PY-09: every test chargeback gets an evidence response without manual action', async () => {
    const r = await paid();
    const remote = h.paystack.openDispute(r.reference);
    await disputeEvent(
      'charge.dispute.create',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );
    // Replayed by Paystack: still one dispute.
    await disputeEvent(
      'charge.dispute.remind',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );

    const dispute = await disputeOf(r.orderId);
    expect(dispute).toMatchObject({ status: 'open', evidence_submitted_at: null });
    expect(Number(dispute.amount_kobo)).toBe(PRICE); // from Paystack, not the webhook body
    expect(
      (
        await one<{ n: number }>(`SELECT count(*)::int AS n FROM disputes WHERE order_id = $1`, [
          r.orderId,
        ])
      ).n,
    ).toBe(1);
    expect(await orderStatus(r.orderId)).toBe('disputed');
    expect((await h.lastMessage(headOfficeEmail))?.subject).toMatch(
      /^Chargeback raised · ₦[\d,]+ · LK-/,
    );

    // The stored webhook keeps no customer details or messages.
    const stored = await one<{ payload: string }>(
      `SELECT payload::text FROM paystack_events WHERE reference = $1 AND event_type = 'charge.dispute.create'`,
      [r.reference],
    );
    expect(stored.payload).not.toContain('real.person');
    expect(stored.payload).not.toContain('Real Person');

    // The queued job (no human involved).
    const job = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'disputes.respond'
          AND data->>'disputeId' = $1`,
      [dispute.id],
    );
    expect(job.n).toBe(1);
    expect(await h.modules.disputes.respond(dispute.id)).toBe('submitted');

    const fake = h.paystack.disputes.get(remote.id);
    expect(fake?.uploads).toHaveLength(1);
    expect(fake?.uploads[0]).toMatchObject({ contentType: 'application/pdf' });
    expect(fake?.resolutions).toEqual([
      expect.objectContaining({
        resolution: 'declined',
        uploadedFilename: fake?.uploads[0]?.fileName,
      }),
    ]);
    // No personal data goes to Paystack: the pseudonymous payment address and the store's phone.
    expect(fake?.evidence[0]).toMatchObject({
      customerEmail: `o-${r.orderId}@pay.skipa.test`,
      customerName: 'Skipa shopper',
      customerPhone: '+2348000000001',
    });

    const after = await disputeOf(r.orderId);
    expect(after.status).toBe('evidence_submitted');
    expect(after.evidence_files).toHaveLength(1);
    expect(after.evidence_files[0]?.bytes).toBe(fake?.uploads[0]?.bytes);
    expect(after.evidence_files[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    // Run again (a retried job): nothing more is sent.
    expect(await h.modules.disputes.respond(dispute.id)).toBe('skipped');
    expect(h.paystack.disputes.get(remote.id)?.uploads).toHaveLength(1);
  });

  it('a Paystack failure leaves the dispute open for the job to retry', async () => {
    const r = await paid();
    const remote = h.paystack.openDispute(r.reference);
    await disputeEvent(
      'charge.dispute.create',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );
    const { id } = await disputeOf(r.orderId);
    const { ProviderError } = await import('../../../src/integrations/http.ts');
    h.paystack.failDisputesWith(new ProviderError('paystack', 'HTTP 503', true, 503));
    await expect(h.modules.disputes.respond(id)).rejects.toThrow();
    h.paystack.failDisputesWith(undefined);
    expect((await disputeOf(r.orderId)).status).toBe('open');
    // Gap 87: each try is counted, with the last failure, for "Upload failed × n".
    const admin = await signedIn(ids.superAdmin, 'admin');
    const shown = async () =>
      (await h.get('/v1/admin/disputes', admin))
        .json<{ data: (Dispute & Record<string, unknown>)[] }>()
        .data.find((d) => d.id === id);
    expect(await shown()).toMatchObject({
      evidenceAttempts: 1,
      evidenceLastError: expect.stringContaining('503') as string,
    });
    expect(await h.modules.disputes.respond(id)).toBe('submitted');
    expect(await shown()).toMatchObject({ evidenceAttempts: 2, evidenceLastError: null });
  });
});

describe('late evidence (PY-09, PAY-012)', () => {
  it('alerts after 2 hours and critically with under 8 hours left, and clears on submission', async () => {
    const r = await paid();
    const remote = h.paystack.openDispute(r.reference, {
      dueAt: new Date(h.clock.now().getTime() + 16 * 3_600_000).toISOString(),
    });
    await disputeEvent(
      'charge.dispute.create',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );
    const { id } = await disputeOf(r.orderId);
    const alert = async (stage: string) =>
      (
        await h.sql.query(`SELECT severity FROM alerts WHERE dedupe_key = $1 AND status = 'open'`, [
          `PAY-012:${id}:${stage}`,
        ])
      ).rows[0] as { severity: string } | undefined;

    await h.modules.disputes.watchDeadlines();
    expect(await alert('late')).toBeUndefined();
    h.clock.advance(2 * 3_600_000 + 60_000);
    await h.modules.disputes.watchDeadlines();
    expect(await alert('late')).toEqual({ severity: 'high' });
    h.clock.advance(7 * 3_600_000);
    await h.modules.disputes.watchDeadlines();
    expect(await alert('critical')).toEqual({ severity: 'critical' });

    await h.modules.disputes.respond(id);
    expect(await alert('late')).toBeUndefined();
    expect(await alert('critical')).toBeUndefined();
  });
});

describe('the outcome (AD-09)', () => {
  it('a lost chargeback: the store owes it, the reserve pays it, the POS is told', async () => {
    const r = await paid();
    const remote = h.paystack.openDispute(r.reference);
    await disputeEvent(
      'charge.dispute.create',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );
    const { id } = await disputeOf(r.orderId);
    await h.modules.disputes.respond(id);
    const before = await reserveBalance();

    h.paystack.settleDispute(remote.id, 'resolved', 'merchant-accepted');
    await disputeEvent('charge.dispute.resolve', remote.id, r.reference, 'resolved');

    expect((await disputeOf(r.orderId)).status).toBe('lost');
    expect(await orderStatus(r.orderId)).toBe('chargeback_lost');
    const owed = await one<{ kind: string; amount_kobo: string }>(
      `SELECT kind, amount_kobo FROM financial_adjustments WHERE references_id = $1`,
      [id],
    );
    expect(owed).toEqual({ kind: 'chargeback_receivable', amount_kobo: String(PRICE) });
    expect(await reserveBalance()).toBe(before - PRICE);
    const posting = await one<{ kind: string; payload: { reason: string; totalKobo: number } }>(
      `SELECT kind, payload FROM pos_postings WHERE idempotency_key = $1`,
      [`chargeback:${id}`],
    );
    expect(posting).toMatchObject({
      kind: 'chargeback',
      payload: { reason: 'chargeback', totalKobo: PRICE },
    });

    // Replayed resolve: nothing is counted twice.
    await disputeEvent('charge.dispute.resolve', remote.id, r.reference, 'resolved');
    expect(await reserveBalance()).toBe(before - PRICE);

    const receivables = await h.get(
      '/v1/admin/receivables',
      await signedIn(ids.superAdmin, 'admin'),
    );
    expect(receivables.statusCode).toBe(200);
    expect(
      receivables
        .json<{ organisationId: string; balanceKobo: number }[]>()
        .find((x) => x.organisationId === fx.org)?.balanceKobo,
    ).toBeGreaterThanOrEqual(PRICE);
  });

  it('a won chargeback only closes', async () => {
    const r = await paid();
    const remote = h.paystack.openDispute(r.reference);
    await disputeEvent(
      'charge.dispute.create',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );
    const { id } = await disputeOf(r.orderId);
    await h.modules.disputes.respond(id);
    h.paystack.settleDispute(remote.id, 'resolved', 'declined');
    await disputeEvent('charge.dispute.resolve', remote.id, r.reference, 'resolved');
    expect((await disputeOf(r.orderId)).status).toBe('won');
    expect(await orderStatus(r.orderId)).toBe('chargeback_won');
    expect(
      (await h.sql.query(`SELECT 1 FROM financial_adjustments WHERE references_id = $1`, [id]))
        .rowCount,
    ).toBe(0);
  });
});

describe('a store pays what it owes (gap 90; lead, 8 Dec 2026)', () => {
  it('a super admin records a payment with a reason, never more than the balance', async () => {
    const r = await paid();
    const remote = h.paystack.openDispute(r.reference);
    await disputeEvent(
      'charge.dispute.create',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );
    const { id } = await disputeOf(r.orderId);
    await h.modules.disputes.respond(id);
    h.paystack.settleDispute(remote.id, 'resolved', 'merchant-accepted');
    await disputeEvent('charge.dispute.resolve', remote.id, r.reference, 'resolved');

    const admin = await signedIn(ids.superAdmin, 'admin');
    type Receivable = {
      organisationId: string;
      balanceKobo: number;
      items: { kind: string; amountKobo: number; disputeId: string | null; reason: string }[];
    };
    const mine = async () =>
      (await h.get('/v1/admin/receivables', admin))
        .json<Receivable[]>()
        .find((x) => x.organisationId === fx.org);
    const owed = await mine();
    expect(owed?.items).toContainEqual(
      expect.objectContaining({ kind: 'chargeback', amountKobo: PRICE, disputeId: id }),
    );
    const balance = owed?.balanceKobo ?? 0;
    const pay = (body: unknown, headers = admin) =>
      h.post(`/v1/admin/receivables/${fx.org}/payments`, body, headers);
    expect((await pay({ amountKobo: 100, reason: 'short' })).statusCode).toBe(400);
    expect(
      (await pay({ amountKobo: balance + 1, reason: 'Transfer TRF-1 from the store' })).statusCode,
    ).toBe(409);
    expect(
      (
        await pay(
          { amountKobo: 100, reason: 'Transfer TRF-1 from the store' },
          await signedIn(ids.manager, 'store'),
        )
      ).statusCode,
    ).toBe(403);

    const part = await pay({ amountKobo: 100, reason: 'Transfer TRF-1 from the store' });
    expect(part.statusCode).toBe(201);
    expect(part.json<Receivable>()).toMatchObject({ balanceKobo: balance - 100 });
    expect(part.json<Receivable>().items[0]).toMatchObject({
      kind: 'payment',
      amountKobo: -100,
      reason: 'Transfer TRF-1 from the store',
    });
    const rest = await pay({ amountKobo: balance - 100, reason: 'Transfer TRF-2 closes it' });
    expect(rest.json<Receivable>()).toMatchObject({ balanceKobo: 0 });
    expect(await mine()).toBeUndefined();
    expect((await pay({ amountKobo: 1, reason: 'Nothing left to pay here' })).statusCode).toBe(409);
    const audit = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit.audit_log
        WHERE action = 'receivable.payment' AND organisation_id = $1`,
      [fx.org],
    );
    expect(audit.n).toBe(2);
  });
});

describe('lists, re-send and the reserve', () => {
  it('the store sees its own chargebacks; the super admin sees all and can re-send', async () => {
    const r = await paid();
    const remote = h.paystack.openDispute(r.reference);
    await disputeEvent(
      'charge.dispute.create',
      remote.id,
      r.reference,
      'awaiting-merchant-feedback',
    );
    const { id } = await disputeOf(r.orderId);

    const mine = await h.get(
      '/v1/store/disputes?status=open',
      await signedIn(ids.manager, 'store'),
    );
    expect(mine.statusCode).toBe(200);
    expect(mine.json<{ data: Dispute[] }>().data.find((d) => d.id === id)).toMatchObject({
      orderId: r.orderId,
      amountKobo: PRICE,
      status: 'open',
      liability: 'store',
    });
    // Gaps 9, 11, 85: the store, branch and raised date, and the branch filter.
    const row = mine.json<{ data: Record<string, unknown>[] }>().data.find((d) => d.id === id);
    const { branch_id: branchId, name } = await one<{ branch_id: string; name: string }>(
      `SELECT o.branch_id, b.name FROM orders o JOIN branches b ON b.id = o.branch_id
        WHERE o.id = $1`,
      [r.orderId],
    );
    expect(row).toMatchObject({ branchId, branchName: name });
    expect(typeof row?.createdAt).toBe('string');
    expect(typeof row?.storeName).toBe('string');
    const oneBranch = await h.get(
      `/v1/store/disputes?branchId=${branchId}`,
      await signedIn(ids.manager, 'store'),
    );
    expect(oneBranch.json<{ data: Dispute[] }>().data.map((d) => d.id)).toContain(id);
    expect(
      (
        await h.get(
          `/v1/store/disputes?branchId=${branchId}`,
          await signedIn(ids.otherManager, 'store'),
        )
      ).statusCode,
    ).toBe(403);
    const theirs = await h.get('/v1/store/disputes', await signedIn(ids.otherManager, 'store'));
    expect(theirs.json<{ data: Dispute[] }>().data.map((d) => d.id)).not.toContain(id);
    expect(
      (await h.get('/v1/admin/disputes', await signedIn(ids.manager, 'store'))).statusCode,
    ).toBe(403);

    const all = await h.get(
      '/v1/admin/disputes?status=open',
      await signedIn(ids.superAdmin, 'admin'),
    );
    expect(all.json<{ data: Dispute[] }>().data.map((d) => d.id)).toContain(id);

    const resend = await h.post(
      `/v1/admin/disputes/${id}/evidence`,
      {},
      { ...(await signedIn(ids.superAdmin, 'admin')), ...key() },
    );
    expect(resend.statusCode).toBe(202);
    expect(resend.json<Dispute>()).toMatchObject({ id, status: 'open' });
    await h.modules.disputes.respond(id);
    const again = await h.post(
      `/v1/admin/disputes/${id}/evidence`,
      {},
      { ...(await signedIn(ids.superAdmin, 'admin')), ...key() },
    );
    expect(again.statusCode).toBe(409);
  });

  it('reserve entries: top-ups add, adjustments may subtract, each one audited', async () => {
    const before = (
      await h.get('/v1/admin/chargeback-reserve', await signedIn(ids.superAdmin, 'admin'))
    ).json<{
      balanceKobo: number;
      lowWaterMarkKobo: number;
    }>();
    expect(before.lowWaterMarkKobo).toBeGreaterThan(0);
    const note = `Top-up ${tag} ${createHash('sha1').update(tag).digest('hex').slice(0, 6)}`;
    const top = await h.post(
      '/v1/admin/chargeback-reserve/entries',
      { entryType: 'top_up', amountKobo: 50_000_000, note },
      await signedIn(ids.superAdmin, 'admin'),
    );
    expect(top.statusCode).toBe(201);
    const after = top.json<{
      balanceKobo: number;
      entries: { note: string; amountKobo: number }[];
    }>();
    expect(after.entries.find((e) => e.note === note)?.amountKobo).toBe(50_000_000);
    const bad = await h.post(
      '/v1/admin/chargeback-reserve/entries',
      { entryType: 'top_up', amountKobo: -5, note: 'negative top-up' },
      await signedIn(ids.superAdmin, 'admin'),
    );
    expect(bad.statusCode).toBe(400);
    expect(
      (
        await h.post(
          '/v1/admin/chargeback-reserve/entries',
          { entryType: 'adjustment', amountKobo: -1_000, note: 'bank fee correction' },
          await signedIn(ids.superAdmin, 'admin'),
        )
      ).statusCode,
    ).toBe(201);
    const audit = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'reserve.entry' AND reason = $1`,
      [note],
    );
    expect(audit.n).toBe(1);
  });
});
