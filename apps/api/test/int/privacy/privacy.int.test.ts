// Privacy (NF-16, NF-17, AD §7.6): a shopper's export and deletion, head office's view of requests
// from its shoppers, the retention purge, and store offboarding (exports for hand-over, then
// personal data removed after 30 days). Tests that move the clock run last.
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

let h: IdentityHarness;
const tag = randomBytes(3).toString('hex');
const DAY = 24 * 60 * 60 * 1000;

type DataRequest = {
  id: string;
  type: string;
  status: string;
  dueAt: string;
  downloadUrl: string | null;
};

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}
const id = async (sql: string, params: unknown[] = []) =>
  (await one<{ id: string }>(sql, params)).id;
const count = async (sql: string, params: unknown[] = []) =>
  (await one<{ n: number }>(sql, params)).n;

const phone = () => `+234803${String(Math.floor(Math.random() * 9_000_000) + 1_000_000)}`;

async function device() {
  return id(`INSERT INTO devices (platform, app_version) VALUES ('web', '1') RETURNING id`);
}

async function shopper(name: string, phoneNumber: string, email: string | null) {
  return id(
    `INSERT INTO pii.shoppers (phone_hmac, phone_enc, phone_masked, name, email_enc, email_hmac)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      h.crypto.lookupKey('phone', phoneNumber),
      h.crypto.encrypt(phoneNumber, 'pii.shoppers.phone'),
      `${phoneNumber.slice(0, 7)} *** ${phoneNumber.slice(-4)}`,
      name,
      email === null ? null : h.crypto.encrypt(email, 'pii.shoppers.email'),
      email === null ? null : h.crypto.lookupKey('email', email),
    ],
  );
}

async function shopperSession(shopperId: string, deviceId: string) {
  const token = randomBytes(32).toString('base64url');
  await h.sql.query(
    `INSERT INTO sessions (token_hash, subject_type, subject_id, surface, device_id,
       idle_timeout_seconds, absolute_expires_at)
     VALUES ($1, 'shopper', $2, 'shopper', $3, 7776000, now() + interval '90 days')`,
    [createHash('sha256').update(token).digest(), shopperId, deviceId],
  );
  return { authorization: `Bearer ${token}`, 'x-skipa-client': 'shopper/1.0.0' };
}

async function ticket(org: string, branch: string, shopperId: string | null, deviceId: string) {
  const contact = await id(
    `INSERT INTO pii.contact_details (device_id, email_enc, email_masked, purpose, expires_at)
     VALUES ($1, '\\x00', 'g***@x.test', 'support_reply', now() + interval '1 year') RETURNING id`,
    [deviceId],
  );
  const ticketId = await id(
    `INSERT INTO support_tickets (organisation_id, branch_id, ticket_number, shopper_id, device_id,
       guest_contact_id, category, context_snapshot, first_reply_due_at, client_request_id)
     VALUES ($1, $2, $3, $4, $5, $6, 'payment', '{}', now() + interval '1 hour', gen_random_uuid())
     RETURNING id`,
    [org, branch, `T-${tag}-${randomBytes(3).toString('hex')}`, shopperId, deviceId, contact],
  );
  await h.sql.query(
    `INSERT INTO support_messages (ticket_id, organisation_id, author_type, body, internal_note)
     VALUES ($1, $2, 'shopper', 'I was charged twice', false),
            ($1, $2, 'store', 'checking with the bank (internal)', true)`,
    [ticketId, org],
  );
  return { ticketId, contact };
}

const fx = { org: '', branch: '', other: '' };
let ho: Record<string, string>;
let manager: Record<string, string>;
let otherHo: Record<string, string>;
let admin: Record<string, string>;
let adminId = '';

beforeAll(async () => {
  h = await identityHarness();
  const f = await staffFixture(h.sql, `privacy-${tag}`);
  fx.org = f.org;
  fx.branch = f.branch;
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  manager = (await staffSession(h.sql, (await f.user('store_manager')).id)).headers;
  const g = await staffFixture(h.sql, `privacy-other-${tag}`);
  fx.other = g.org;
  otherHo = (await staffSession(h.sql, (await g.user('head_office_admin')).id)).headers;
  adminId = await id(
    `INSERT INTO users (organisation_id, email, name, role, status)
     VALUES (NULL, $1, 'Tolu Admin', 'super_admin', 'active') RETURNING id`,
    [`admin.privacy.${tag}@skipa.test`],
  );
  admin = (await staffSession(h.sql, adminId, 'admin')).headers;
});

describe('shopper data export (NF-16)', () => {
  const s = { id: '', device: '', phone: phone(), headers: {} as Record<string, string> };
  let requestId = '';

  beforeAll(async () => {
    s.device = await device();
    s.id = await shopper('Amaka Obi', s.phone, `amaka.${tag}@example.test`);
    s.headers = await shopperSession(s.id, s.device);
    await h.sql.query(
      `INSERT INTO pii.visited_stores (shopper_id, organisation_id, first_visit_at, last_visit_at)
       VALUES ($1, $2, now(), now())`,
      [s.id, fx.org],
    );
    await h.sql.query(
      `INSERT INTO pii.consents (shopper_id, kind, notice_version, granted)
       VALUES ($1, 'privacy_notice', '2026-11', true)`,
      [s.id],
    );
    await h.sql.query(
      `INSERT INTO orders (organisation_id, branch_id, device_id, shopper_id, order_number, status,
         item_count, total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
       VALUES ($1, $2, $3, $4, $5, 'paid', 1, 450000, 0, 0, $5, now())`,
      [fx.org, fx.branch, s.device, s.id, `PRV-${tag}-1`],
    );
    await h.sql.query(
      `INSERT INTO star_ledger (shopper_id, organisation_id, delta, reason, rule_version, award_date_wat)
       VALUES ($1, $2, 1, 'visit', 1, current_date)`,
      [s.id, fx.org],
    );
    await ticket(fx.org, fx.branch, s.id, s.device);
  });

  it('asks for an export once; bad types are refused; the list shows it', async () => {
    const res = await h.post('/v1/me/data-requests?type=export', {}, s.headers);
    expect(res.statusCode).toBe(201);
    const created = res.json<DataRequest>();
    expect(created).toMatchObject({ type: 'export', status: 'received', downloadUrl: null });
    expect(new Date(created.dueAt).getTime() - h.clock.now().getTime()).toBeGreaterThan(29 * DAY);
    requestId = created.id;

    expect((await h.post('/v1/me/data-requests?type=export', {}, s.headers)).statusCode).toBe(409);
    expect((await h.post('/v1/me/data-requests?type=everything', {}, s.headers)).statusCode).toBe(
      400,
    );
    const mine = (await h.get('/v1/me/data-requests', s.headers)).json<DataRequest[]>();
    expect(mine.map((r) => r.id)).toEqual([requestId]);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM audit.audit_log
          WHERE action = 'data_request.export' AND target_id = $1`,
        [requestId],
      ),
    ).toBe(1);
  });

  it('head office of a visited store sees it, without the file; others do not', async () => {
    const list = await h.get('/v1/store/data-requests', ho);
    expect(list.statusCode).toBe(200);
    const seen = list.json<DataRequest[]>().find((r) => r.id === requestId);
    expect(seen).toMatchObject({ type: 'export', downloadUrl: null, completedAt: null });
    // Gap 67 (lead, 7 Dec 2026): who asked, by the store label rule; no consent → masked number.
    const extra = seen as DataRequest & { shopperLabel: string; createdAt: string };
    expect(extra.shopperLabel).toMatch(/^Shopper · /);
    expect(typeof extra.createdAt).toBe('string');
    expect((await h.get('/v1/store/data-requests', manager)).statusCode).toBe(403);
    const other = (await h.get('/v1/store/data-requests', otherHo)).json<DataRequest[]>();
    expect(other.some((r) => r.id === requestId)).toBe(false);
  });

  it('the hourly job builds the JSON file; only that shopper can download it', async () => {
    await h.modules.privacy.processRequests();
    const [done] = (await h.get('/v1/me/data-requests', s.headers)).json<DataRequest[]>();
    expect(done).toMatchObject({
      status: 'completed',
      downloadUrl: `/v1/me/data-requests/${requestId}/download`,
    });
    const file = await h.get(done?.downloadUrl ?? '', s.headers);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-disposition']).toMatch(/attachment; filename="skipa-my-data-/);
    const data = file.json<{
      profile: { name: string; phone: string; email: string | null };
      consents: unknown[];
      visitedStores: { store: string }[];
      orders: { orderNumber: string; totalKobo: number; items: unknown[] }[];
      stars: unknown[];
      supportTickets: { messages: { body: string }[] }[];
    }>();
    expect(data.profile).toMatchObject({
      name: 'Amaka Obi',
      phone: s.phone,
      email: `amaka.${tag}@example.test`,
    });
    expect(data.consents).toHaveLength(1);
    expect(data.visitedStores.map((v) => v.store)).toEqual([`Org privacy-${tag}`]);
    expect(data.orders).toMatchObject([{ orderNumber: `PRV-${tag}-1`, totalKobo: 450000 }]);
    expect(data.stars).toHaveLength(1);
    // Store staff's internal notes are not the shopper's data.
    expect(data.supportTickets[0]?.messages.map((m) => m.body)).toEqual(['I was charged twice']);

    // Not another shopper's, and the store's list never carries the link.
    const otherDevice = await device();
    const stranger = await shopperSession(
      await shopper('Someone Else', phone(), null),
      otherDevice,
    );
    expect((await h.get(done?.downloadUrl ?? '', stranger)).statusCode).toBe(404);
    expect((await h.get(done?.downloadUrl ?? '', ho)).statusCode).toBe(403);
  });

  it('a new export can be asked once the last one is done', async () => {
    const again = await h.post('/v1/me/data-requests', {}, s.headers);
    expect(again.statusCode).toBe(201);
    expect(again.json<DataRequest>().type).toBe('export');
  });
});

describe('shopper deletion (NF-16, AD §7.6)', () => {
  it('anonymises the profile, unlinks everything and keeps financial records', async () => {
    const dev = await device();
    const number = phone();
    const shopperId = await shopper('Bayo Ade', number, `bayo.${tag}@example.test`);
    const headers = await shopperSession(shopperId, dev);
    await h.sql.query(`INSERT INTO pii.shopper_devices (shopper_id, device_id) VALUES ($1, $2)`, [
      shopperId,
      dev,
    ]);
    await h.sql.query(
      `INSERT INTO pii.visited_stores (shopper_id, organisation_id, first_visit_at, last_visit_at)
       VALUES ($1, $2, now(), now())`,
      [shopperId, fx.org],
    );
    await h.sql.query(
      `INSERT INTO orders (organisation_id, branch_id, device_id, shopper_id, order_number, status,
         item_count, total_kobo, platform_fee_bps, platform_fee_kobo, idempotency_key, paid_at)
       VALUES ($1, $2, $3, $4, $5, 'paid', 1, 90000, 0, 0, $5, now())`,
      [fx.org, fx.branch, dev, shopperId, `PRV-${tag}-2`],
    );
    const { ticketId, contact } = await ticket(fx.org, fx.branch, shopperId, dev);
    await h.sql.query(
      `INSERT INTO otp_challenges (channel, purpose, destination_hmac, destination_masked, code_hash,
         expires_at)
       VALUES ('sms', 'shopper_sign_in', $1, 'x', '\\x00', now() + interval '10 minutes')`,
      [h.crypto.lookupKey('phone', number)],
    );
    await h.sql.query(
      `INSERT INTO notifications (recipient_type, recipient_id, channel, template_key,
         destination_masked)
       VALUES ('shopper', $1, 'email', 'receipt', 'b***@example.test')`,
      [shopperId],
    );

    const res = await h.post('/v1/me/data-requests?type=delete', {}, headers);
    expect(res.statusCode).toBe(201);
    const requestId = res.json<DataRequest>().id;
    await h.modules.privacy.processRequests();

    const row = await one<Record<string, unknown>>(
      `SELECT name, status, phone_masked, email_enc, email_hmac, deleted_at, phone_hmac
         FROM pii.shoppers WHERE id = $1`,
      [shopperId],
    );
    expect(row).toMatchObject({
      name: 'Deleted shopper',
      status: 'deleted',
      phone_masked: '',
      email_enc: null,
      email_hmac: null,
    });
    expect(row.deleted_at).not.toBeNull();
    expect(row.phone_hmac).not.toEqual(h.crypto.lookupKey('phone', number));
    const n = (sql: string) => count(sql, [shopperId]);
    expect(
      await n(`SELECT count(*)::int AS n FROM pii.shopper_devices WHERE shopper_id = $1`),
    ).toBe(0);
    expect(await n(`SELECT count(*)::int AS n FROM pii.visited_stores WHERE shopper_id = $1`)).toBe(
      0,
    );
    expect(
      await n(
        `SELECT count(*)::int AS n FROM sessions WHERE subject_id = $1 AND revoked_at IS NULL`,
      ),
    ).toBe(0);
    expect(
      await n(
        `SELECT count(*)::int AS n FROM notifications
          WHERE recipient_id = $1 AND destination_masked IS NOT NULL`,
      ),
    ).toBe(0);
    expect(
      await count(`SELECT count(*)::int AS n FROM otp_challenges WHERE destination_hmac = $1`, [
        h.crypto.lookupKey('phone', number),
      ]),
    ).toBe(0);
    expect(
      await count(`SELECT count(*)::int AS n FROM pii.contact_details WHERE id = $1`, [contact]),
    ).toBe(0);
    expect(
      await one(`SELECT guest_contact_id FROM support_tickets WHERE id = $1`, [ticketId]),
    ).toEqual({ guest_contact_id: null });
    // Financial records stay, pointing at the tombstone.
    expect(await n(`SELECT count(*)::int AS n FROM orders WHERE shopper_id = $1`)).toBe(1);
    expect(await one(`SELECT status FROM pii.data_requests WHERE id = $1`, [requestId])).toEqual({
      status: 'completed',
    });
    expect(
      await n(
        `SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'shopper.delete'
           AND target_id = $1`,
      ),
    ).toBe(1);
    // Signed out, and head office still sees the request.
    expect((await h.get('/v1/me/data-requests', headers)).statusCode).toBe(401);
    const store = (await h.get('/v1/store/data-requests', ho)).json<DataRequest[]>();
    const done = store.find((r) => r.id === requestId);
    expect(done).toMatchObject({
      type: 'delete',
      status: 'completed',
      shopperLabel: 'Former shopper',
    });
    expect((done as DataRequest & { completedAt: string | null }).completedAt).not.toBeNull();
  });

  it('alerts the Skipa team when a request is 5 days from its deadline (PRIV-001)', async () => {
    const shopperId = await shopper('Late Request', phone(), null);
    // Not picked up because another run holds it: in progress, started just now.
    const requestId = await id(
      `INSERT INTO pii.data_requests (shopper_id, type, status, due_at, started_at)
       VALUES ($1, 'export', 'in_progress', now() + interval '2 days', now()) RETURNING id`,
      [shopperId],
    );
    await h.modules.privacy.processRequests();
    expect(
      await one(`SELECT code, severity, scope FROM alerts WHERE dedupe_key = $1`, [
        `PRIV-001:${requestId}`,
      ]),
    ).toEqual({ code: 'PRIV-001', severity: 'high', scope: 'platform' });

    // The request is carried out: the alert closes.
    await h.sql.query(
      `UPDATE pii.data_requests SET started_at = now() - interval '1 day' WHERE id = $1`,
      [requestId],
    );
    await h.modules.privacy.processRequests();
    expect(
      await one(`SELECT status FROM alerts WHERE dedupe_key = $1`, [`PRIV-001:${requestId}`]),
    ).toEqual({ status: 'resolved' });
  });
});

describe('retention purge (AD §7.6)', () => {
  it('removes expired guest emails, old sessions, codes, keys, errors and export files', async () => {
    const dev = await device();
    const old = await ticket(fx.org, fx.branch, null, dev);
    const open = await ticket(fx.org, fx.branch, null, dev);
    await h.sql.query(
      `UPDATE support_tickets SET status = 'resolved', resolved_at = now() - interval '100 days'
        WHERE id = $1`,
      [old.ticketId],
    );
    await h.sql.query(
      `UPDATE pii.contact_details SET expires_at = now() - interval '1 day' WHERE id IN ($1, $2)`,
      [old.contact, open.contact],
    );
    const sessionHash = randomBytes(32);
    await h.sql.query(
      `INSERT INTO sessions (token_hash, subject_type, subject_id, surface, idle_timeout_seconds,
         absolute_expires_at, created_at, last_seen_at)
       VALUES ($1, 'shopper', gen_random_uuid(), 'shopper', 3600, now() - interval '40 days',
         now() - interval '50 days', now() - interval '45 days')`,
      [sessionHash],
    );
    const idemKey = randomUUID();
    await h.sql.query(
      `INSERT INTO idempotency_keys (scope, key, request_hash, status, expires_at)
       VALUES ('test', $1, '\\x00', 'completed', now() - interval '1 hour')`,
      [idemKey],
    );
    await h.sql.query(
      `INSERT INTO error_events (code, severity, app, release, environment, occurred_at)
       VALUES ($1, 'low', 'api', 'r', 'test', now() - interval '25 months')`,
      [`T${tag}`],
    );

    // An export made 8 days ago, with its file on disk.
    const created = await h.post(
      '/v1/store/exports',
      { dataset: 'receipts', format: 'csv', filters: {} },
      { ...ho, 'idempotency-key': randomUUID() },
    );
    const exportId = created.json<{ id: string }>().id;
    await h.modules.exports.build(exportId);
    await h.sql.query(`UPDATE exports SET completed_at = now() - interval '8 days' WHERE id = $1`, [
      exportId,
    ]);

    const result = await h.modules.privacy.retentionPurge();
    expect(result.contactDetails).toBeGreaterThanOrEqual(1);
    expect(
      await count(`SELECT count(*)::int AS n FROM pii.contact_details WHERE id = $1`, [
        old.contact,
      ]),
    ).toBe(0);
    // The open ticket keeps its guest email even past the date.
    expect(
      await count(`SELECT count(*)::int AS n FROM pii.contact_details WHERE id = $1`, [
        open.contact,
      ]),
    ).toBe(1);
    expect(
      await count(`SELECT count(*)::int AS n FROM sessions WHERE token_hash = $1`, [sessionHash]),
    ).toBe(0);
    expect(
      await count(`SELECT count(*)::int AS n FROM idempotency_keys WHERE key = $1`, [idemKey]),
    ).toBe(0);
    expect(
      await count(`SELECT count(*)::int AS n FROM error_events WHERE code = $1`, [`T${tag}`]),
    ).toBe(0);
    expect(await one(`SELECT status, storage_key FROM exports WHERE id = $1`, [exportId])).toEqual({
      status: 'expired',
      storage_key: null,
    });
  });
});

describe('store offboarding (NF-17)', () => {
  const store = { org: '', branch: '', staffId: '', contact: '' };

  beforeAll(async () => {
    const f = await staffFixture(h.sql, `offboard-${tag}`);
    store.org = f.org;
    store.branch = f.branch;
    store.staffId = (await f.user('store_manager')).id;
    await staffSession(h.sql, store.staffId);
    const pending = await f.user('exit_checker', 'pending');
    await h.sql.query(
      `INSERT INTO staff_invites (organisation_id, user_id, email, token_hash, expires_at, invited_by)
       VALUES ($1, $2, $3, $4, now() + interval '7 days', $5)`,
      [store.org, pending.id, pending.email, randomBytes(32), store.staffId],
    );
    const s = await shopper('Visited Offboarded', phone(), null);
    await h.sql.query(
      `INSERT INTO pii.visited_stores (shopper_id, organisation_id, first_visit_at, last_visit_at)
       VALUES ($1, $2, now(), now())`,
      [s, store.org],
    );
    store.contact = (await ticket(store.org, store.branch, null, await device())).contact;
  });

  it('ending a store queues its offboarding; the start queues every store export', async () => {
    const res = await h.app.inject({
      method: 'PATCH',
      url: `/v1/admin/organisations/${store.org}`,
      payload: { status: 'ended', reason: 'Contract ended by the store' },
      headers: { 'x-skipa-client': 'admin/1.0.0', ...admin },
    });
    expect(res.statusCode).toBe(200);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'privacy.store_offboarding'
           AND data->>'organisationId' = $1 AND data->>'requestedBy' = $2`,
        [store.org, adminId],
      ),
    ).toBe(1);

    const started = await h.modules.privacy.startOffboarding(store.org, adminId);
    expect(started?.exportIds).toHaveLength(8);
    // Starting twice does nothing.
    expect(await h.modules.privacy.startOffboarding(store.org, adminId)).toBeUndefined();
    expect(
      await count(`SELECT count(*)::int AS n FROM exports WHERE organisation_id = $1`, [store.org]),
    ).toBe(8);
    const request = await one<{ status: string; due_at: Date }>(
      `SELECT status, due_at FROM pii.data_requests
        WHERE type = 'store_offboarding' AND organisation_id = $1`,
      [store.org],
    );
    expect(request.status).toBe('received');
    expect(
      await one(`SELECT data_deletion_due_on IS NOT NULL AS set FROM organisations WHERE id = $1`, [
        store.org,
      ]),
    ).toEqual({ set: true });

    // Before 30 days nothing is removed.
    await h.modules.privacy.runOffboardings();
    expect(await one(`SELECT name FROM users WHERE id = $1`, [store.staffId])).toEqual({
      name: 'Test store_manager',
    });
  });

  it('a store ended without the job is picked up by the daily run (no exports, alert)', async () => {
    const f = await staffFixture(h.sql, `missed-${tag}`);
    await h.sql.query(`UPDATE organisations SET status = 'ended', ended_at = now() WHERE id = $1`, [
      f.org,
    ]);
    await h.modules.privacy.runOffboardings();
    expect(
      await count(
        `SELECT count(*)::int AS n FROM pii.data_requests
          WHERE type = 'store_offboarding' AND organisation_id = $1`,
        [f.org],
      ),
    ).toBe(1);
    expect(
      await count(`SELECT count(*)::int AS n FROM exports WHERE organisation_id = $1`, [f.org]),
    ).toBe(0);
    expect(
      await count(`SELECT count(*)::int AS n FROM alerts WHERE dedupe_key = $1`, [
        `PRIV-001:offboarding-exports:${f.org}`,
      ]),
    ).toBe(1);
  });

  // Moves the clock: keep last.
  it('after 30 days removes staff and shopper-link personal data, keeps the rest', async () => {
    h.clock.advance(31 * DAY);
    await h.modules.privacy.runOffboardings();
    const user = await one<Record<string, unknown>>(
      `SELECT name, email, status FROM users WHERE id = $1`,
      [store.staffId],
    );
    expect(user).toMatchObject({ name: 'Removed user', status: 'removed' });
    expect(String(user.email)).toMatch(/@removed\.invalid$/);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM sessions
          WHERE subject_id = $1 AND revoked_at IS NULL`,
        [store.staffId],
      ),
    ).toBe(0);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM staff_invites
          WHERE organisation_id = $1 AND (status = 'pending' OR email NOT LIKE '%@removed.invalid')`,
        [store.org],
      ),
    ).toBe(0);
    expect(
      await count(`SELECT count(*)::int AS n FROM pii.visited_stores WHERE organisation_id = $1`, [
        store.org,
      ]),
    ).toBe(0);
    expect(
      await count(`SELECT count(*)::int AS n FROM pii.contact_details WHERE id = $1`, [
        store.contact,
      ]),
    ).toBe(0);
    expect(
      await one(
        `SELECT status FROM pii.data_requests WHERE type = 'store_offboarding' AND organisation_id = $1`,
        [store.org],
      ),
    ).toEqual({ status: 'completed' });
    expect(
      await count(
        `SELECT count(*)::int AS n FROM audit.audit_log
          WHERE action = 'organisation.offboarding_complete' AND organisation_id = $1`,
        [store.org],
      ),
    ).toBe(1);
  });

  it('a shopper export link stops working after 7 days and the purge removes the file', async () => {
    // The first describe block's export completed 31 days ago on this clock.
    const rows = await h.sql.query<{ id: string }>(
      `SELECT id FROM pii.data_requests WHERE type = 'export' AND file_key IS NOT NULL`,
    );
    expect(rows.rows.length).toBeGreaterThan(0);
    await h.modules.privacy.retentionPurge();
    expect(
      await count(
        `SELECT count(*)::int AS n FROM pii.data_requests WHERE id = ANY($1) AND file_key IS NOT NULL`,
        [rows.rows.map((r) => r.id)],
      ),
    ).toBe(0);
  });
});
