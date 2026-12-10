// Monitoring (ER-01, ER-02, ER-09, ER-11): coded errors logged by the API land in error_events
// (sampled per code, store and minute) and show on the super admin Errors screen; Service health
// reports each dependency; the Sentry tunnel forwards only our own DSNs, scrubs events again and
// indexes coded web-app errors.
import { randomBytes } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { ErrorIndex, installErrorIndex } from '../../../src/platform/error-index.ts';
import {
  identityHarness,
  staffFixture,
  staffSession,
  type IdentityHarness,
} from '../identity/harness.ts';

const DSN = 'https://publickey@glitchtip.skipa.test/3';
const forwarded: { url: string; body: string }[] = [];

let h: IdentityHarness;
let index: ErrorIndex;
const tag = randomBytes(3).toString('hex');
let admin: Record<string, string>;
let ho: Record<string, string>;
let org = '';

type ErrorSummary = {
  code: string;
  message: string;
  severity: string;
  count: number;
  storeName?: string | null;
  lastSeenAt: string;
  release?: string;
  glitchtipUrl?: string | null;
};
type Health = { service: string; status: 'ok' | 'warn' | 'bad'; detail?: string };

async function count(sql: string, params: unknown[] = []) {
  const { rows } = await h.sql.query<{ n: number }>(sql, params);
  return rows[0]?.n ?? 0;
}

beforeAll(async () => {
  h = await identityHarness({
    monitoring: {
      frontendDsns: [DSN],
      glitchtipUrl: 'https://errors.skipa.test/skipa',
      grafanaUrl: 'https://grafana.skipa.test',
      forward: (url, body) => {
        forwarded.push({ url, body: body.toString('utf8') });
        return Promise.resolve({ status: 200 });
      },
    },
  });
  index = new ErrorIndex({
    pool: h.db.platform,
    app: 'api',
    release: 'api@0.0.0+test',
    environment: 'test',
    now: h.clock.now,
  });
  installErrorIndex(index);
  const f = await staffFixture(h.sql, `monitoring-${tag}`);
  org = f.org;
  ho = (await staffSession(h.sql, (await f.user('head_office_admin')).id)).headers;
  const { rows } = await h.sql.query<{ id: string }>(
    `INSERT INTO users (organisation_id, email, name, role, status)
     VALUES (NULL, $1, 'Ola Admin', 'super_admin', 'active') RETURNING id`,
    [`admin.monitoring.${tag}@skipa.test`],
  );
  admin = (await staffSession(h.sql, rows[0]?.id ?? '', 'admin')).headers;
});

afterAll(() => {
  installErrorIndex(undefined);
});

describe('error index and the Errors screen (ER-11)', () => {
  it('a coded error logged during a request is indexed once per code, store and minute', async () => {
    // A store's head office calling an admin route: refused, and logged with its code and the
    // head office's store.
    const first = await h.get('/v1/admin/errors', ho);
    expect(first.statusCode).toBeGreaterThanOrEqual(400);
    const code = first.json<{ error: { code: string } }>().error.code;
    await h.get('/v1/admin/errors', ho);
    await index.flush();
    expect(
      await count(
        `SELECT count(*)::int AS n FROM error_events WHERE code = $1 AND organisation_id = $2`,
        [code, org],
      ),
    ).toBe(1);

    const list = await h.get(`/v1/admin/errors?organisationId=${org}`, admin);
    expect(list.statusCode).toBe(200);
    const rows = list.json<ErrorSummary[]>();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      code,
      count: 1,
      storeName: `Org monitoring-${tag}`,
      release: 'api@0.0.0+test',
      glitchtipUrl: `https://errors.skipa.test/skipa/issues?query=code%3A${code}`,
    });

    // A minute later the same error counts again.
    h.clock.advance(61_000);
    await h.get('/v1/admin/errors', ho);
    await index.flush();
    const again = (await h.get(`/v1/admin/errors?organisationId=${org}`, admin)).json<
      ErrorSummary[]
    >();
    expect(again[0]?.count).toBe(2);
  });

  it('filters by module and release; validates its filters; admin only', async () => {
    index.record({ code: 'PAY-010', app: 'worker', organisationId: org, release: 'worker@9' });
    await index.flush();
    const pay = (await h.get(`/v1/admin/errors?module=pay&organisationId=${org}`, admin)).json<
      ErrorSummary[]
    >();
    expect(pay).toEqual([
      expect.objectContaining({
        code: 'PAY-010',
        severity: 'critical',
        message: 'Amount/currency/subaccount mismatch',
        release: 'worker@9',
      }),
    ]);
    const byRelease = (await h.get('/v1/admin/errors?release=worker@9', admin)).json<
      ErrorSummary[]
    >();
    expect(byRelease.map((r) => r.code)).toEqual(['PAY-010']);
    expect((await h.get('/v1/admin/errors?module=pay-1', admin)).statusCode).toBe(400);
    expect((await h.get('/v1/admin/errors?from=2020-01-01', admin)).statusCode).toBe(400);
    expect((await h.get('/v1/admin/errors?organisationId=nope', admin)).statusCode).toBe(400);
    expect((await h.get('/v1/admin/errors?from=2026-13-01', admin)).statusCode).toBe(400);
  });
});

describe('service health (ER-09)', () => {
  it('reports every dependency; a forced-off breaker and failing SMS show as bad', async () => {
    const res = await h.get('/v1/admin/health', admin);
    expect(res.statusCode).toBe(200);
    const health = res.json<Health[]>();
    expect(health.map((s) => s.service)).toEqual([
      'api',
      'database',
      'queue',
      'paystack',
      'pos',
      'sms',
      'email',
      'telegram',
      'backups',
    ]);
    // The test database does not archive WAL.
    expect(health.find((s) => s.service === 'backups')).toMatchObject({
      status: 'warn',
      detail: 'WAL archiving is off',
    });
    expect(health.find((s) => s.service === 'paystack')?.status).toBe('ok');

    await h.modules.payments.availability.force('forced_unavailable', null);
    for (let i = 0; i < 4; i += 1)
      await h.sql.query(
        `INSERT INTO notifications (recipient_type, channel, template_key, status)
         VALUES ('shopper', 'sms', 'shopper_code', 'failed')`,
      );
    const after = (await h.get('/v1/admin/health', admin)).json<Health[]>();
    expect(after.find((s) => s.service === 'paystack')).toMatchObject({ status: 'bad' });
    expect(after.find((s) => s.service === 'sms')?.status).toBe('bad');
    await h.modules.payments.availability.force('auto', null);

    expect((await h.get('/v1/admin/health', ho)).statusCode).toBeGreaterThanOrEqual(401);
  });
});

describe('backup watch (AD §12.6: SYS-004, SYS-005)', () => {
  // The host's timers write backup_runs as the superuser; the platform role only reads it.
  const owner = new pg.Client({ connectionString: inject('db').ownerUrl });
  beforeAll(() => owner.connect());
  afterAll(() => owner.end());
  const openAlerts = async (code: string) =>
    (
      await h.sql.query<{ dedupe_key: string; body: string }>(
        `SELECT dedupe_key, body FROM alerts
          WHERE scope = 'platform' AND code = $1 AND status <> 'resolved' ORDER BY dedupe_key`,
        [code],
      )
    ).rows;
  const run = async (kind: string, ok: boolean, hoursAgo: number, minutes = 5) => {
    const finished = new Date(h.clock.now().getTime() - hoursAgo * 3_600_000);
    await owner.query(
      `INSERT INTO backup_runs (kind, ok, started_at, finished_at, repo)
       VALUES ($1, $2, $3::timestamptz - make_interval(mins => $4), $3, 'local')`,
      [kind, ok, finished.toISOString(), minutes],
    );
  };

  it('reads the archiver and backup history; alerts on an old backup and a failed drill, then resolves', async () => {
    await owner.query('DELETE FROM backup_runs');
    await h.modules.monitoring.backupWatch();
    expect(await openAlerts('SYS-005')).toEqual([]);
    expect(await openAlerts('SYS-004')).toEqual([]); // archiving is off in tests

    await run('full', true, 30);
    await run('restore_drill', false, 2);
    await h.modules.monitoring.backupWatch();
    expect(await openAlerts('SYS-005')).toEqual([
      { dedupe_key: 'platform:SYS-005:backup', body: 'the last good backup finished 30 h ago' },
      { dedupe_key: 'platform:SYS-005:drill', body: 'the last restore drill failed' },
    ]);

    await run('diff', true, 1);
    await run('restore_drill', true, 0.5, 12);
    await h.modules.monitoring.backupWatch();
    expect(await openAlerts('SYS-005')).toEqual([]);

    const health = (await h.get('/v1/admin/health', admin)).json<Health[]>();
    expect(health.find((s) => s.service === 'backups')?.detail).toBe('WAL archiving is off');
    await owner.query('DELETE FROM backup_runs');
  });

  it('only the platform role can read backup_runs, and it cannot write them', async () => {
    const roles = await h.sql.query<{ role: string; privilege: string }>(
      `SELECT grantee AS role, privilege_type AS privilege FROM information_schema.role_table_grants
        WHERE table_name = 'backup_runs' AND grantee IN ('skipa_app', 'skipa_platform') ORDER BY 1, 2`,
    );
    expect(roles.rows).toEqual([{ role: 'skipa_platform', privilege: 'SELECT' }]);
  });
});

describe('critical watch (AD §10.5: PAY-013, PAY-014, SYS-006, SYS-007)', () => {
  const owner = new pg.Client({ connectionString: inject('db').ownerUrl });
  beforeAll(() => owner.connect());
  afterAll(() => owner.end());
  const open = async () =>
    (
      await h.sql.query<{ code: string; body: string }>(
        `SELECT code, body FROM alerts WHERE scope = 'platform' AND status <> 'resolved'
            AND code IN ('PAY-013', 'PAY-014', 'SYS-006', 'SYS-007') ORDER BY code`,
      )
    ).rows;

  it('raises on 5xx above 5% and a full disk, resolves when they recover; stats come from the API', async () => {
    const minute = new Date(Math.floor(h.clock.now().getTime() / 60_000) * 60_000 - 120_000);
    await h.sql.query(
      `INSERT INTO http_minute_stats (minute, instance, requests, errors_5xx) VALUES ($1, 'test:1', 200, 30)`,
      [minute.toISOString()],
    );
    await owner.query(
      `INSERT INTO host_checks (check_key, value, detail, observed_at)
       VALUES ('disk_used_pct', 95, '/: 3G free', now())
       ON CONFLICT (check_key) DO UPDATE SET value = 95, detail = '/: 3G free'`,
    );
    await h.modules.monitoring.criticalWatch();
    expect(await open()).toEqual([
      { code: 'SYS-006', body: '30 of 200 API requests answered 5xx in the last 5 min' },
      { code: 'SYS-007', body: 'disk 95% used (/: 3G free)' },
    ]);

    await h.sql.query('DELETE FROM http_minute_stats');
    await owner.query(`UPDATE host_checks SET value = 40 WHERE check_key = 'disk_used_pct'`);
    await h.modules.monitoring.criticalWatch();
    expect(await open()).toEqual([]);

    // The platform role may add to a minute's counts (the API's flush) but not rewrite the host's.
    await expect(
      h.sql.query(`UPDATE host_checks SET value = 1 WHERE check_key = 'disk_used_pct'`),
    ).rejects.toThrow(/permission denied/);
    await owner.query('DELETE FROM host_checks');
  });
});

describe('Sentry tunnel (ER-01, ER-02)', () => {
  const post = (body: string, contentType = 'text/plain;charset=UTF-8') =>
    h.app.inject({
      method: 'POST',
      url: '/v1/monitoring/tunnel',
      payload: body,
      headers: { 'content-type': contentType, origin: 'http://localhost:5173' },
    });

  it('forwards our own DSN to GlitchTip, scrubbed, without attachments; indexes the code', async () => {
    forwarded.length = 0;
    const requestId = '0193a1f2-0000-7000-8000-0000c044ad01';
    const event = {
      event_id: 'a'.repeat(32),
      message: 'API PAY-002 on POST /v1/orders failed for ada@example.com',
      release: 'store@1.2.0+abc',
      environment: 'production',
      tags: { app: 'store', error_code: 'PAY-002', request_id: requestId },
      contexts: { browser: { name: 'Chrome', version: '131' } },
      request: { url: 'https://stores.skipa.ng/refunds?q=1' },
    };
    const attachment = 'binary\ncontent';
    const envelope = [
      JSON.stringify({ dsn: DSN, event_id: event.event_id }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify(event),
      JSON.stringify({ type: 'attachment', length: Buffer.byteLength(attachment) }),
      attachment,
      '',
    ].join('\n');
    const res = await post(envelope);
    expect(res.statusCode).toBe(200);
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0]?.url).toBe('https://glitchtip.skipa.test/api/3/envelope/');
    const lines = forwarded[0]?.body.trim().split('\n') ?? [];
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[1] ?? '{}')).toEqual({ type: 'event' });
    const sent = JSON.parse(lines[2] ?? '{}') as { message: string };
    expect(sent.message).not.toContain('ada@example.com');

    await index.flush();
    const { rows } = await h.sql.query(
      `SELECT app, release, environment, route_or_screen, browser, severity FROM error_events
        WHERE code = 'PAY-002' AND request_id = $1`,
      [requestId],
    );
    expect(rows).toEqual([
      {
        app: 'store',
        release: 'store@1.2.0+abc',
        environment: 'production',
        route_or_screen: '/refunds',
        browser: 'Chrome 131',
        severity: 'high',
      },
    ]);
  });

  it('drops envelopes for other DSNs and malformed bodies, still answering 200', async () => {
    forwarded.length = 0;
    const foreign = [
      JSON.stringify({ dsn: 'https://key@sentry.example.com/9' }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify({ message: 'x' }),
    ].join('\n');
    expect((await post(foreign)).statusCode).toBe(200);
    expect((await post('not an envelope')).statusCode).toBe(200);
    expect(
      (await post(`${JSON.stringify({ dsn: DSN })}\n{"type":"attachment","length":999}\nshort`))
        .statusCode,
    ).toBe(200);
    expect(forwarded).toHaveLength(0);
  });
});

describe('the Errors screen: figures, one event and resolving (gaps 96, 97)', () => {
  const post = (lines: unknown[]) =>
    h.app.inject({
      method: 'POST',
      url: '/v1/monitoring/tunnel',
      payload: [JSON.stringify({ dsn: DSN }), ...lines.map((l) => JSON.stringify(l)), ''].join(
        '\n',
      ),
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
    });
  const release = `store@2.0.0+${tag}`;
  const session = (sid: string, extra: Record<string, unknown>) => [
    { type: 'session' },
    { sid, attrs: { release }, ...extra },
  ];
  const event = (rel: string, requestId: string) => [
    { type: 'event' },
    {
      event_id: randomBytes(16).toString('hex'),
      message: 'API AUTH-008 on POST /v1/store/refunds',
      release: rel,
      environment: 'production',
      tags: { app: 'store', error_code: 'AUTH-008', request_id: requestId, role: 'store_manager' },
      contexts: {
        browser: { name: 'Firefox', version: '133' },
        os: { name: 'Android', version: '14' },
        device: { model: 'Pixel 7' },
      },
      request: { url: 'https://stores.skipa.ng/refunds' },
    },
  ];

  it('counts sessions per release, gives one event with log links, and resolves a code', async () => {
    const a = `${tag}-a`;
    const b = `${tag}-b`;
    await post(session(a, { init: true, status: 'ok', errors: 0 }));
    await post(session(b, { init: true, status: 'ok', errors: 0 }));
    await post(session(b, { status: 'ok', errors: 1 }));
    await post(session(b, { status: 'exited', errors: 1 }));
    await post(session(a, { status: 'exited', errors: 0 }));
    const requestId = `req-${tag}`;
    await post(event(release, requestId));
    await index.flush();

    const summary = await h.get('/v1/admin/errors/summary', admin);
    expect(summary.statusCode).toBe(200);
    const figures = summary.json<{
      errorRateAlertPct: number;
      uptime30dPct: number | null;
      releases: { release: string }[];
      byBrowser: { browser: string; events: number }[];
    }>();
    expect(figures).toMatchObject({ errorRateAlertPct: 2, uptime30dPct: null });
    expect(figures.releases.find((r) => r.release === release)).toMatchObject({
      sessions: 2,
      sessionsWithError: 1,
      errorRatePct: 50,
      events: 1,
    });
    expect(figures.byBrowser.some((r) => r.browser === 'Firefox')).toBe(true);
    expect(
      (await h.get('/v1/admin/errors?module=auth&browser=firefox', admin))
        .json<ErrorSummary[]>()
        .map((e) => e.code),
    ).toContain('AUTH-008');

    const latest = await h.get('/v1/admin/errors/AUTH-008/latest', admin);
    expect(latest.statusCode).toBe(200);
    const e = latest.json<{ logsUrl: string; paystackLogsUrl: string }>();
    expect(e).toMatchObject({
      code: 'AUTH-008',
      app: 'store',
      release,
      screen: '/refunds',
      browser: 'Firefox 133',
      device: 'Android 14 · Pixel 7',
      role: 'store_manager',
      requestId,
      resolution: null,
    });
    expect(e.logsUrl.startsWith('https://grafana.skipa.test/explore?left=')).toBe(true);
    const expr = (url: string) =>
      (
        JSON.parse(new URL(url).searchParams.get('left') ?? '{}') as {
          queries: { expr: string }[];
        }
      ).queries[0]?.expr;
    expect(expr(e.logsUrl)).toBe(`{service=~"api|worker"} |= "${requestId}"`);
    expect(expr(e.paystackLogsUrl)).toBe(
      `{service="api"} |= "${requestId}" | json | event="paystack.call"`,
    );
    expect((await h.get('/v1/admin/errors/SCAN-404/latest', admin)).statusCode).toBe(404);

    const resolve = (code: string, body: unknown, headers = admin) =>
      h.post(`/v1/admin/errors/${code}/resolve`, body, headers);
    expect((await resolve('AUTH-008', { release: 'store@2.0.1' }, ho)).statusCode).toBe(403);
    expect((await resolve('NOPE-001', { release: 'store@2.0.1' })).statusCode).toBe(404);
    const done = await resolve('AUTH-008', { release: 'store@2.0.1', note: 'Fixed the guard' });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({
      resolution: { release: 'store@2.0.1', note: 'Fixed the guard', resolvedByName: 'Ola Admin' },
    });
    const listed = () =>
      h
        .get('/v1/admin/errors?module=auth', admin)
        .then((r) => r.json<(ErrorSummary & { resolution: { reopened: boolean } | null })[]>())
        .then((rows) => rows.find((r) => r.code === 'AUTH-008'));
    expect((await listed())?.resolution).toMatchObject({ reopened: false });

    // Seen again in a later release: it is back.
    h.clock.advance(2 * 60_000);
    await post(event('store@2.0.2', `req2-${tag}`));
    await index.flush();
    expect((await listed())?.resolution).toMatchObject({ reopened: true });
    expect(
      await count(`SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'error.resolve'`),
    ).toBeGreaterThan(0);
  });
});
