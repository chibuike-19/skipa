// POS postings worker (PO-03–05, PRD 12.5, AD §6.7): sales, refunds and chargebacks queued in
// pos_postings reach an API-mode POS on the Skipa till; failures back off 1, 2, 5, 10 minutes then
// every 10 minutes for 24 hours; 5 failures in a row pause the organisation's postings for 10
// minutes and alert head office (dashboard + email) and the super admin; a rejection stops at once
// (POS-010) and 24 hours of failures give up (POS-012). File-mode postings wait for the daily file.
import { randomUUID } from 'node:crypto';

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { mockPosState } from '../../../src/integrations/pos/registry.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const api = { org: '', branch: '', headOffice: '' };
const file = { org: '', branch: '' };
let receiptSeq = 0;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

async function connect(org: string, connector: string, mode: 'api' | 'file') {
  await h.sql.query(
    `INSERT INTO pos_connections (organisation_id, connector_key, mode, config_enc, status,
       skipa_till_id)
     VALUES ($1, $2, $3, $4, 'live', 'TILL-SKIPA')`,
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

/** Queue a sale as the Paid transaction does; returns the posting and its receipt number. */
async function queueSale(where: { org: string; branch: string }, totalKobo = 250_000) {
  receiptSeq += 1;
  const orderId = randomUUID();
  const receiptNumber = `R-LK-${String(90_000 + receiptSeq)}`;
  await h.db.withPlatformTx((tx) =>
    h.modules.pos.queueSaleIn(tx, {
      orderId,
      organisationId: where.org,
      branchId: where.branch,
      receiptNumber,
      branchCode: 'LK',
      paidAt: h.clock.now().toISOString(),
      lines: [
        {
          productId: randomUUID(),
          barcode: '6156000231187',
          quantity: 1,
          unitPriceKobo: totalKobo,
          lineTotalKobo: totalKobo,
        },
      ],
      totalKobo,
      tenders: [{ channel: 'card', amountKobo: totalKobo, reference: `ref-${orderId}` }],
    }),
  );
  const { id } = await one<{ id: string }>(
    `SELECT id FROM pos_postings WHERE idempotency_key = $1`,
    [`sale:${orderId}`],
  );
  return { id, orderId, receiptNumber };
}

const posting = (id: string) =>
  one<{
    status: string;
    attempts: number;
    pos_reference: string | null;
    last_error_code: string | null;
    next_attempt_at: Date | null;
  }>(
    `SELECT status, attempts, pos_reference, last_error_code, next_attempt_at
       FROM pos_postings WHERE id = $1`,
    [id],
  );

/** What the worker would send now for this organisation (the dispatch query, one org). */
async function due(org: string) {
  const { rows } = await h.sql.query<{ id: string }>(
    `SELECT p.id FROM pos_postings p JOIN pos_connections c USING (organisation_id)
      WHERE p.organisation_id = $1 AND p.status IN ('pending', 'failed')
        AND p.next_attempt_at <= $2
        AND (c.postings_paused_until IS NULL OR c.postings_paused_until <= $2)
      ORDER BY p.next_attempt_at, p.id`,
    [org, h.clock.now()],
  );
  return rows.map((r) => r.id);
}

const alert = (key: string) =>
  one<{ status: string; code: string; occurrences: number } | undefined>(
    `SELECT status, code, occurrences FROM alerts WHERE dedupe_key = $1
      ORDER BY first_seen_at DESC LIMIT 1`,
    [key],
  );

const emailsTo = async (userId: string) =>
  (
    await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications
        WHERE recipient_id = $1 AND template_key = 'pos_posting_failing'`,
      [userId],
    )
  ).n;

beforeAll(async () => {
  h = await identityHarness();
  const a = await staffFixture(h.sql, 'postings-api');
  api.org = a.org;
  api.branch = a.branch;
  api.headOffice = (await a.user('head_office_admin')).id;
  await connect(a.org, 'mock_pos', 'api');
  const f = await staffFixture(h.sql, 'postings-file');
  file.org = f.org;
  file.branch = f.branch;
  await connect(f.org, 'generic_csv', 'file');
});

beforeEach(async () => {
  mockPosState.reset();
  // Each test starts with nothing waiting and the breaker closed.
  await h.sql.query(
    `UPDATE pos_postings SET status = 'posted', next_attempt_at = NULL
      WHERE organisation_id = $1 AND status IN ('pending', 'failed')`,
    [api.org],
  );
  await h.sql.query(
    `UPDATE pos_connections SET posting_failures = 0, postings_paused_until = NULL
      WHERE organisation_id = $1`,
    [api.org],
  );
  await h.sql.query(`UPDATE alerts SET status = 'resolved' WHERE organisation_id = $1`, [api.org]);
});

describe('POS postings (PO-03–05)', () => {
  it('a Paid sale is sent straight away to the Skipa till, once', async () => {
    const sale = await queueSale(api);
    const job = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'pos.post' AND data->>'postingId' = $1`,
      [sale.id],
    );
    expect(job.n).toBe(1);

    expect(await h.modules.pos.post(sale.id)).toBe('posted');
    const row = await posting(sale.id);
    expect(row).toMatchObject({ status: 'posted', attempts: 1, last_error_code: null });
    expect(row.pos_reference).toMatch(/^MOCK-/);
    expect(mockPosState.posted()).toEqual([
      expect.objectContaining({ key: sale.receiptNumber, kind: 'sale', tillId: 'TILL-SKIPA' }),
    ]);
    // Posted is final: another job for it does nothing.
    expect(await h.modules.pos.post(sale.id)).toBe('skipped');
    expect(mockPosState.calls).toBe(1);
  });

  it('ac-12.5-3: after a 2-hour POS outage all sales post once with no duplicates', async () => {
    const start = h.clock.now();
    mockPosState.failUntil(new Date(start.getTime() + 2 * 3_600_000));
    // The first answer after the outage is lost: the POS keeps the sale, Skipa retries it.
    mockPosState.loseResponses(1);
    const sales = [];
    for (let i = 0; i < 30; i += 1) sales.push(await queueSale(api, 100_000 + i * 1_000));
    const ho = (await staffSession(h.sql, api.headOffice)).headers;
    await h.sql.query(
      `UPDATE sessions SET last_seen_at = $2, absolute_expires_at = $2::timestamptz + interval '1 day'
        WHERE subject_id = $1`,
      [api.headOffice, start],
    );

    let healthDuringOutage: { status: string; pendingPostings: number } | null = null;
    let minute = 0;
    for (; minute <= 24 * 60; minute += 1) {
      for (const id of await due(api.org)) await h.modules.pos.post(id);
      if (minute === 30) {
        await h.sql.query(`UPDATE sessions SET last_seen_at = $2 WHERE subject_id = $1`, [
          api.headOffice,
          h.clock.now(),
        ]);
        healthDuringOutage = (await h.get('/v1/store/pos/health', ho)).json();
        // Postings are paused and head office has been told, once.
        expect(await alert(`pos-failing:${api.org}`)).toMatchObject({
          status: 'open',
          code: 'POS-010',
        });
        expect(await alert(`pos-failing:platform:${api.org}`)).toMatchObject({ status: 'open' });
        expect(await emailsTo(api.headOffice)).toBe(1);
      }
      const left = await one<{ n: number }>(
        `SELECT count(*)::int AS n FROM pos_postings WHERE organisation_id = $1 AND status <> 'posted'`,
        [api.org],
      );
      if (left.n === 0) break;
      h.clock.advance(60_000);
    }

    expect(healthDuringOutage).toMatchObject({ status: 'failing', pendingPostings: 30 });
    // Every sale is in the POS exactly once, within 30 minutes of it coming back.
    expect(minute).toBeGreaterThanOrEqual(120);
    expect(minute).toBeLessThan(150);
    const held = mockPosState.posted();
    expect(held).toHaveLength(30);
    expect(new Set(held.map((e) => e.key))).toEqual(new Set(sales.map((s) => s.receiptNumber)));
    for (const s of sales) expect((await posting(s.id)).status).toBe('posted');
    // The breaker kept the POS from being hammered: 5 calls per pause, not every sale every time.
    expect(mockPosState.calls).toBeLessThan(140);
    expect(h.logs.some((l) => l.event === 'pos.postings_paused')).toBe(true);
    // Recovered: the alert closes on its own; still one email.
    expect(await alert(`pos-failing:${api.org}`)).toMatchObject({ status: 'resolved' });
    expect(await emailsTo(api.headOffice)).toBe(1);
  });

  it('a sale the POS rejects stops at once as POS-010 and tells head office', async () => {
    const before = await emailsTo(api.headOffice);
    const sale = await queueSale(api);
    mockPosState.reject(sale.receiptNumber);
    expect(await h.modules.pos.post(sale.id)).toBe('dead');
    expect(await posting(sale.id)).toMatchObject({
      status: 'dead',
      attempts: 1,
      last_error_code: 'POS-010',
      next_attempt_at: null,
    });
    expect(await alert(`pos-dead:${api.org}`)).toMatchObject({ status: 'open', code: 'POS-010' });
    expect(await alert(`pos-dead:platform:${api.org}`)).toMatchObject({ status: 'open' });
    expect(await emailsTo(api.headOffice)).toBe(before + 1);
    // A rejection does not count towards the breaker.
    const conn = await one<{ posting_failures: number }>(
      `SELECT posting_failures FROM pos_connections WHERE organisation_id = $1`,
      [api.org],
    );
    expect(conn.posting_failures).toBe(0);

    // Fixed at the POS and retried (the reconciliation Retry button): posted, so the alert closes.
    mockPosState.reset();
    const { idempotency_key: key } = await one<{ idempotency_key: string }>(
      `SELECT idempotency_key FROM pos_postings WHERE id = $1`,
      [sale.id],
    );
    expect(await h.db.withPlatformTx((tx) => h.modules.pos.retryPostingIn(tx, key))).toBe('queued');
    expect(await h.modules.pos.post(sale.id)).toBe('posted');
    expect(await alert(`pos-dead:${api.org}`)).toMatchObject({ status: 'resolved' });
    expect(await alert(`pos-dead:platform:${api.org}`)).toMatchObject({ status: 'resolved' });
  });

  it('backs off 1, 2 and 5 minutes, and gives up 24 hours after queueing (POS-012)', async () => {
    const sale = await queueSale(api);
    mockPosState.failUntil(new Date(h.clock.now().getTime() + 48 * 3_600_000));
    const waits: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const at = h.clock.now().getTime();
      expect(await h.modules.pos.post(sale.id)).toBe('failed');
      const next = (await posting(sale.id)).next_attempt_at;
      waits.push(Math.round(((next?.getTime() ?? 0) - at) / 60_000));
      h.clock.advance((next?.getTime() ?? at) - at);
    }
    expect(waits).toEqual([1, 2, 5]);
    expect((await posting(sale.id)).last_error_code).toBe('POS-010');

    await h.sql.query(
      `UPDATE pos_postings SET created_at = created_at - interval '24 hours' WHERE id = $1`,
      [sale.id],
    );
    expect(await h.modules.pos.post(sale.id)).toBe('dead');
    expect(await posting(sale.id)).toMatchObject({
      status: 'dead',
      attempts: 4,
      last_error_code: 'POS-012',
    });
    expect(await alert(`pos-dead:${api.org}`)).toMatchObject({ status: 'open', code: 'POS-012' });

    // Entered at the till instead: head office resolves its reconciliation item, so the alert
    // closes (what resolving an item and every reconciliation run check).
    const { source_id: orderId } = await one<{ source_id: string }>(
      `SELECT source_id FROM pos_postings WHERE id = $1`,
      [sale.id],
    );
    const close = () =>
      h.db.withPlatformTx((tx) => h.modules.pos.closeDeadAlertIfHandledIn(tx, api.org));
    const item = async (status: 'open' | 'resolved') => {
      const { id: runId } = await one<{ id: string }>(
        `INSERT INTO reconciliation_runs (organisation_id, business_date, trigger, status)
         VALUES ($1, current_date, 'manual', 'completed') RETURNING id`,
        [api.org],
      );
      await h.sql.query(
        `INSERT INTO reconciliation_items (run_id, organisation_id, subject_type,
           subject_id, receipt_ok, pos_ok, paystack_ok, cause, detail, status)
         VALUES ($1, $2, 'order', $3, true, false, true, 'pos_missing', 'test', $4)`,
        [runId, api.org, orderId, status],
      );
    };
    await item('open');
    await close();
    expect(await alert(`pos-dead:${api.org}`)).toMatchObject({ status: 'open' });
    await item('resolved');
    await close();
    expect(await alert(`pos-dead:${api.org}`)).toMatchObject({ status: 'resolved' });
    expect(await alert(`pos-dead:platform:${api.org}`)).toMatchObject({ status: 'resolved' });
  });

  it('refunds and chargebacks post with their own keys', async () => {
    const sale = await queueSale(api);
    expect(await h.modules.pos.post(sale.id)).toBe('posted');
    for (const reason of ['refund', 'chargeback'] as const) {
      const sourceId = randomUUID();
      await h.db.withPlatformTx((tx) =>
        h.modules.pos.queueRefundIn(tx, {
          sourceId,
          organisationId: api.org,
          branchId: api.branch,
          originalReceiptNumber: sale.receiptNumber,
          branchCode: 'LK',
          refundedAt: h.clock.now().toISOString(),
          reason,
          lines: [
            {
              productId: randomUUID(),
              barcode: null,
              quantity: 1,
              unitPriceKobo: 250_000,
              lineTotalKobo: 250_000,
            },
          ],
          totalKobo: 250_000,
          method: reason === 'refund' ? 'cash' : 'chargeback',
        }),
      );
      const { id } = await one<{ id: string }>(
        `SELECT id FROM pos_postings WHERE idempotency_key = $1`,
        [`${reason}:${sourceId}`],
      );
      expect(await h.modules.pos.post(id)).toBe('posted');
    }
    expect(mockPosState.posted().map((e) => e.kind)).toEqual(['sale', 'refund', 'chargeback']);
  });

  it('the minute dispatch queues due API postings and leaves file-mode ones for the daily file', async () => {
    const apiSale = await queueSale(api);
    const fileSale = await queueSale(file);
    await h.sql.query(`DELETE FROM pgboss.job WHERE name = 'pos.post' AND data ? 'postingId'`);
    await h.modules.pos.dispatchPostings();
    const { rows } = await h.sql.query<{ id: string }>(
      `SELECT data->>'postingId' AS id FROM pgboss.job WHERE name = 'pos.post'`,
    );
    const queued = rows.map((r) => r.id);
    expect(queued).toContain(apiSale.id);
    expect(queued).not.toContain(fileSale.id);
    expect(await h.modules.pos.post(fileSale.id)).toBe('skipped');
    expect((await posting(fileSale.id)).status).toBe('pending');
  });
});
