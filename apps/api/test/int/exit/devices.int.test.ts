// Exit phones (NF-26, EX-10, 6.6 AC: manager alert within 60 s of the last heartbeat) and unusual
// checker patterns (EX-08, Q22).
import { createHash, randomBytes } from 'node:crypto';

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
let checker = { id: '', email: '' };
let managerEmail = '';
let managerHeaders: Record<string, string> = {};

const ALWAYS_OPEN = Object.fromEntries(
  ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '23:59']]]),
);

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await h.sql.query(sql, params);
  return rows[0] as T;
}

/** An exit session on a registered exit phone at `branchId`. */
async function exitPhone(branchId: string, label: string) {
  const device = await h.device('exit/1.0.0');
  const deviceId = h.modules.auth.devices.verify(device) ?? '';
  const { id: exitDeviceId } = await one<{ id: string }>(
    `INSERT INTO exit_devices (organisation_id, branch_id, device_id, label) VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [fx.org, branchId, deviceId, label],
  );
  const session = await staffSession(h.sql, checker.id, 'exit', branchId);
  await h.sql.query(`UPDATE sessions SET exit_device_id = $2 WHERE token_hash = $1`, [
    createHash('sha256').update(session.token).digest(),
    exitDeviceId,
  ]);
  return { exitDeviceId, headers: { ...session.headers, 'x-skipa-device': device } };
}

const beat = (headers: Record<string, string>) =>
  h.post('/v1/exit/heartbeat', { sentAt: h.clock.now().toISOString() }, headers);

const deviceRow = (id: string) =>
  one<{ status: string; offline_alerted_at: Date | null }>(
    `SELECT status, offline_alerted_at FROM exit_devices WHERE id = $1`,
    [id],
  );

beforeAll(async () => {
  h = await identityHarness();
  // ALWAYS_OPEN closes for 23:59 WAT; a run starting near it jumps just past midnight instead.
  const wat = new Date(h.clock.now().getTime() + 60 * 60_000);
  const minuteOfDay = wat.getUTCHours() * 60 + wat.getUTCMinutes();
  if (minuteOfDay >= 23 * 60 + 40) h.clock.advance((24 * 60 + 1 - minuteOfDay) * 60_000);
  fx = await staffFixture(h.sql, `phones-${tag}`);
  await h.sql.query(`UPDATE branches SET opening_hours = $2, name = $3 WHERE id = $1`, [
    fx.branch,
    JSON.stringify(ALWAYS_OPEN),
    `Lekki ${tag}`,
  ]);
  checker = await fx.user('exit_checker');
  const m = await fx.user('store_manager');
  managerEmail = m.email;
  managerHeaders = (await staffSession(h.sql, m.id, 'store', fx.branch)).headers;
});

describe('heartbeats and the offline alert (NF-26, EX-10)', () => {
  it('goes offline at 45 s, alerts the manager at 60 s, and clears when it is back', async () => {
    const phone = await exitPhone(fx.branch, 'Exit phone 1');
    expect((await beat(phone.headers)).statusCode).toBe(204);
    expect((await deviceRow(phone.exitDeviceId)).status).toBe('online');

    h.clock.advance(30_000);
    await h.modules.exit.monitorHeartbeats();
    expect((await deviceRow(phone.exitDeviceId)).status).toBe('online');

    h.clock.advance(16_000); // 46 s since the last heartbeat
    await h.modules.exit.monitorHeartbeats();
    expect(await deviceRow(phone.exitDeviceId)).toEqual({
      status: 'offline',
      offline_alerted_at: null,
    });

    h.clock.advance(15_000); // 61 s
    await h.modules.exit.monitorHeartbeats();
    expect((await deviceRow(phone.exitDeviceId)).offline_alerted_at).not.toBeNull();
    const alert = await one<{ code: string; scope: string; status: string; title: string }>(
      `SELECT code, scope, status, title FROM alerts WHERE dedupe_key = $1`,
      [`EXIT-004:${phone.exitDeviceId}`],
    );
    expect(alert).toMatchObject({ code: 'EXIT-004', scope: 'branch', status: 'open' });
    expect(alert.title).toContain('Exit phone 1');
    // Dashboard only: no email to the managers (lead, 10 Dec 2026).
    expect((await h.lastMessage(managerEmail))?.subject).not.toBe(
      `Exit phone offline at Lekki ${tag}`,
    );

    // One alert per outage.
    h.clock.advance(15_000);
    await h.modules.exit.monitorHeartbeats();
    expect(
      (
        await one<{ occurrences: number }>(`SELECT occurrences FROM alerts WHERE dedupe_key = $1`, [
          `EXIT-004:${phone.exitDeviceId}`,
        ])
      ).occurrences,
    ).toBe(1);

    expect((await beat(phone.headers)).statusCode).toBe(204);
    expect(await deviceRow(phone.exitDeviceId)).toEqual({
      status: 'online',
      offline_alerted_at: null,
    });
    const resolved = await one<{ status: string }>(
      `SELECT status FROM alerts WHERE dedupe_key = $1`,
      [`EXIT-004:${phone.exitDeviceId}`],
    );
    expect(resolved.status).toBe('resolved');
  });

  const offlineAlert = async (exitDeviceId: string) =>
    (
      await one<{ status: string } | undefined>(`SELECT status FROM alerts WHERE dedupe_key = $1`, [
        `EXIT-004:${exitDeviceId}`,
      ])
    )?.status;

  /** Beats once, then goes silent past 60 s with the branch open. */
  async function goOffline(phone: { headers: Record<string, string> }) {
    expect((await beat(phone.headers)).statusCode).toBe(204);
    h.clock.advance(61_000);
    await h.modules.exit.monitorHeartbeats();
    await h.modules.exit.monitorHeartbeats();
  }

  it('closes the alert when the checker hands over', async () => {
    const phone = await exitPhone(fx.branch, 'Hand-over phone');
    await goOffline(phone);
    expect(await offlineAlert(phone.exitDeviceId)).toBe('open');
    expect((await h.post('/v1/auth/hand-over', {}, phone.headers)).statusCode).toBe(204);
    expect(await offlineAlert(phone.exitDeviceId)).toBe('resolved');
  });

  it('closes the alert when the checker signs out of a phone registered by its heartbeat', async () => {
    const device = await h.device('exit/1.0.0');
    const session = await staffSession(h.sql, checker.id, 'exit', fx.branch);
    await h.sql.query(`UPDATE sessions SET device_id = $2 WHERE token_hash = $1`, [
      createHash('sha256').update(session.token).digest(),
      h.modules.auth.devices.verify(device),
    ]);
    const headers = { ...session.headers, 'x-skipa-device': device };
    await goOffline({ headers });
    const { id } = await one<{ id: string }>(`SELECT id FROM exit_devices WHERE device_id = $1`, [
      h.modules.auth.devices.verify(device),
    ]);
    expect(await offlineAlert(id)).toBe('open');
    expect((await h.post('/v1/auth/sign-out', {}, headers)).statusCode).toBe(204);
    expect(await offlineAlert(id)).toBe('resolved');
  });

  it('does not alert for a phone nobody is signed in on', async () => {
    const phone = await exitPhone(fx.branch, 'Put-away phone');
    expect((await beat(phone.headers)).statusCode).toBe(204);
    expect((await h.post('/v1/auth/sign-out', {}, phone.headers)).statusCode).toBe(204);
    h.clock.advance(61_000);
    await h.modules.exit.monitorHeartbeats();
    expect((await deviceRow(phone.exitDeviceId)).status).toBe('offline');
    expect(await offlineAlert(phone.exitDeviceId)).toBeUndefined();
  });

  it('closes the alert when the branch closes with the checker still signed in', async () => {
    const { id: branch } = await one<{ id: string }>(
      `INSERT INTO branches (organisation_id, code, name, address_line, area, status, opening_hours)
       VALUES ($1, 'EV', 'Evening branch', '1 Road', 'Lekki', 'live', $2) RETURNING id`,
      [fx.org, JSON.stringify(ALWAYS_OPEN)],
    );
    await h.sql.query(
      `INSERT INTO user_branches (user_id, branch_id, organisation_id) VALUES ($1, $2, $3)`,
      [checker.id, branch, fx.org],
    );
    const phone = await exitPhone(branch, 'Evening phone');
    await goOffline(phone);
    expect(await offlineAlert(phone.exitDeviceId)).toBe('open');
    await h.sql.query(`UPDATE branches SET opening_hours = '{}' WHERE id = $1`, [branch]);
    await h.modules.exit.monitorHeartbeats();
    expect(await offlineAlert(phone.exitDeviceId)).toBe('resolved');
  });

  it('does not alert for a phone switched off while the branch is closed', async () => {
    const { id: closed } = await one<{ id: string }>(
      `INSERT INTO branches (organisation_id, code, name, address_line, area, status, opening_hours)
       VALUES ($1, 'CL', 'Closed branch', '1 Road', 'Lekki', 'live', '{}') RETURNING id`,
      [fx.org],
    );
    await h.sql.query(
      `INSERT INTO user_branches (user_id, branch_id, organisation_id) VALUES ($1, $2, $3)`,
      [checker.id, closed, fx.org],
    );
    const phone = await exitPhone(closed, 'Night phone');
    await beat(phone.headers);
    h.clock.advance(61_000);
    await h.modules.exit.monitorHeartbeats();
    await h.modules.exit.monitorHeartbeats();
    expect((await deviceRow(phone.exitDeviceId)).status).toBe('offline');
    const alerts = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM alerts WHERE dedupe_key = $1`,
      [`EXIT-004:${phone.exitDeviceId}`],
    );
    expect(alerts.n).toBe(0);
  });

  it('registers a phone by its device token on the first heartbeat, numbered at its branch', async () => {
    const before = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM exit_devices WHERE branch_id = $1`,
      [fx.branch],
    );
    const device = await h.device('exit/1.0.0');
    const session = await staffSession(h.sql, checker.id, 'exit', fx.branch);
    expect((await beat({ ...session.headers, 'x-skipa-device': device })).statusCode).toBe(204);
    const row = await one<{ label: string; status: string; branch_id: string }>(
      `SELECT label, status, branch_id FROM exit_devices WHERE device_id = $1`,
      [h.modules.auth.devices.verify(device)],
    );
    // Unnamed phones get "Exit phone N" so the EXIT-004 email and the dashboard can tell them apart.
    const label = `Exit phone ${String(before.n + 1)}`;
    expect(row).toEqual({ label, status: 'online', branch_id: fx.branch });
    // Later heartbeats keep the name; the next new phone gets the next number.
    await beat({ ...session.headers, 'x-skipa-device': device });
    const second = await h.device('exit/1.0.0');
    await beat({ ...session.headers, 'x-skipa-device': second });
    const labels = await h.sql.query<{ label: string }>(
      `SELECT label FROM exit_devices WHERE device_id = ANY($1::uuid[]) ORDER BY created_at`,
      [[h.modules.auth.devices.verify(device), h.modules.auth.devices.verify(second)]],
    );
    expect(labels.rows.map((r) => r.label)).toEqual([label, `Exit phone ${String(before.n + 2)}`]);

    const bare = await beat(session.headers);
    expect(bare.statusCode).toBe(400);
    expect((await beat(managerHeaders)).statusCode).toBe(403);
  });
});

describe('unusual checker patterns (EX-08)', () => {
  it('computes signals from 30 days of flagged checks and lists them for the manager', async () => {
    const fast = await fx.user('exit_checker');
    const lenient = await fx.user('exit_checker');
    const strict = await fx.user('exit_checker');
    const insert = (
      userId: string,
      n: number,
      result: 'match' | 'mismatch',
      durationMs: number,
      reasons: string[] = ['price_threshold'],
    ) =>
      h.sql.query(
        `INSERT INTO exit_checks (organisation_id, branch_id, checker_user_id, lookup_method,
           lookup_value_masked, decision, flag_reasons, result, started_at, completed_at,
           duration_ms)
         SELECT $1, $2, $3, 'qr', 'qr:…test', 'flagged', $4::jsonb, $5,
                now() - interval '2 days', now() - interval '2 days', $6
           FROM generate_series(1, $7)`,
        [fx.org, fx.branch, userId, JSON.stringify(reasons), result, durationMs, n],
      );
    await insert(fast.id, 20, 'match', 3_000); // median 3 s
    await insert(fast.id, 6, 'match', 3_000, ['item_count']); // large baskets, never weighed
    await insert(lenient.id, 100, 'match', 20_000); // no mismatches at all
    await insert(strict.id, 30, 'mismatch', 25_000);
    await insert(strict.id, 30, 'match', 25_000);

    expect(await h.modules.exit.computeCheckerSignals()).toBeGreaterThanOrEqual(3);
    expect(await h.modules.exit.computeCheckerSignals()).toBe(0); // once per window

    const res = await h.get(`/v1/store/exit-checks/signals?branchId=${fx.branch}`, managerHeaders);
    expect(res.statusCode).toBe(200);
    const signals =
      res.json<{ userId: string; signal: string; metrics: Record<string, number> }[]>();
    const of = (userId: string) =>
      signals
        .filter((s) => s.userId === userId)
        .map((s) => s.signal)
        .sort();
    expect(of(fast.id)).toEqual(['fast_flagged_checks', 'large_basket_not_weighed']);
    expect(of(lenient.id)).toEqual(['low_mismatch_rate']);
    expect(of(strict.id)).toEqual([]);
    expect(signals.find((s) => s.userId === lenient.id)?.metrics).toMatchObject({
      flaggedChecks: 100,
      mismatchRateBps: 0,
    });
    // Gap 13: typed figures, one set per signal.
    expect(
      Object.keys(
        signals.find((s) => s.userId === fast.id && s.signal === 'large_basket_not_weighed')
          ?.metrics ?? {},
      ).sort(),
    ).toEqual(['largeBaskets', 'notWeighed']);
  });
});
