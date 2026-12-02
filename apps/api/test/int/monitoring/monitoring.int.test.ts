// Monitoring (ER-01, ER-02, ER-09, ER-11): coded errors logged by the API land in error_events
// (sampled per code, store and minute) and show on the super admin Errors screen; Service health
// reports each dependency; the Sentry tunnel forwards only our own DSNs, scrubs events again and
// indexes coded web-app errors.
import { randomBytes } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
    ]);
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
