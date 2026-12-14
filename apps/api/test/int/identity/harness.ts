// The real app with every module wired (src/compose.ts), against the test database, with a
// controllable clock and helpers to read the codes the API queued.
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import type { FastifyInstance, LightMyRequestResponse, RouteOptions } from 'fastify';
import pg from 'pg';
import { afterAll, inject } from 'vitest';

import { buildApp } from '../../../src/app.ts';
import { composeModules, type Modules } from '../../../src/compose.ts';
import { FakePaystack } from '../../../src/integrations/paystack/fake.ts';
import { sealContext, type SealedMessage } from '../../../src/modules/notifications/service.ts';
import { PiiCrypto } from '../../../src/platform/crypto.ts';
import { Database } from '../../../src/platform/db.ts';
import { createLogger } from '../../../src/platform/logger.ts';
import { PGBOSS_SCHEMA, Queue } from '../../../src/platform/queue.ts';
import { RealtimeHub } from '../../../src/platform/realtime.ts';

export const ORIGIN = 'http://localhost:5173';
const key = () => randomBytes(32).toString('base64');
export const WEBHOOK_SECRETS = {
  resend: `whsec_${randomBytes(24).toString('base64')}`,
  sms: randomBytes(16).toString('hex'),
};
export const randomIp = () => `10.${[...randomBytes(3)].join('.')}`;

export class Clock {
  private offsetMs = 0;
  now = () => new Date(Date.now() + this.offsetMs);
  advance(ms: number) {
    this.offsetMs += ms;
  }
}

export interface IdentityHarness {
  app: FastifyInstance;
  db: Database;
  sql: pg.Client;
  clock: Clock;
  /** The API's job sender (tests run worker handlers with it). */
  queue: Queue;
  modules: Modules;
  paystack: FakePaystack;
  /** The exit QR signing keys the app was given. */
  exitKeys: { kid: string; privateKeyPem: string }[];
  crypto: PiiCrypto;
  logs: Record<string, unknown>[];
  /** Register a device and return its token. */
  device(client?: string): Promise<string>;
  post(
    url: string,
    body: unknown,
    headers?: Record<string, string>,
    ip?: string,
  ): Promise<LightMyRequestResponse>;
  get(url: string, headers?: Record<string, string>): Promise<LightMyRequestResponse>;
  put(
    url: string,
    body: unknown,
    headers?: Record<string, string>,
  ): Promise<LightMyRequestResponse>;
  /** The newest message queued for `to` (decrypted from the job payload). */
  lastMessage(to: string): Promise<SealedMessage | undefined>;
  lastCode(to: string): Promise<string>;
}

export async function identityHarness(
  options: {
    monitoring?: Parameters<typeof composeModules>[0]['monitoring'];
    /** Sees every route as it is registered (the route-guard audit). */
    onRoute?: (route: RouteOptions) => void;
    /** OTP_TEST_CODE, as on staging. */
    testCode?: string;
    /** Routes that depend on the environment; 'test' unless given. */
    appEnv?: 'test' | 'production';
  } = {},
): Promise<IdentityHarness> {
  const urls = inject('db');
  const db = new Database({ appUrl: urls.appUrl, platformUrl: urls.platformUrl, poolMax: 5 });
  const queue = Queue.sender(urls.appUrl);
  await queue.start();
  const sql = new pg.Client({ connectionString: urls.platformUrl });
  await sql.connect();
  const clock = new Clock();
  const logs: Record<string, unknown>[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _enc, done) {
      for (const line of chunk.toString().split('\n'))
        if (line) logs.push(JSON.parse(line) as Record<string, unknown>);
      done();
    },
  });
  const logger = createLogger(
    { LOG_LEVEL: 'info', RELEASE: 'api@0.0.0+test', APP_ENV: 'test' },
    'api',
    sink,
  );
  const config = {
    RELEASE: 'api@0.0.0+test',
    PUBLIC_API_URL: 'http://localhost:4000',
    APP_ENV: options.appEnv ?? 'test',
    OTP_PEPPER: key(),
    OTP_DEV_FIXED_CODE: undefined,
    OTP_TEST_CODE: options.testCode,
    DEVICE_TOKEN_SECRET: key(),
    REGISTRATION_TOKEN_SECRET: key(),
    PII_ENCRYPTION_KEY: key(),
    PII_HMAC_KEY: key(),
    TOTP_ENCRYPTION_KEY: key(),
    RESEND_WEBHOOK_SECRET: WEBHOOK_SECRETS.resend,
    SMS_WEBHOOK_SECRET: WEBHOOK_SECRETS.sms,
    SHOPPER_APP_URL: 'https://shop.skipa.test',
    R2_PUBLIC_BASE_URL: 'https://assets.skipa.test',
    STORE_APP_URL: 'https://stores.skipa.test',
    EXIT_APP_URL: 'https://exit.skipa.test',
    ADMIN_APP_URL: 'https://admin.skipa.test',
    FILES_DIR: mkdtempSync(join(tmpdir(), 'skipa-files-')),
    PAYSTACK_SECRET_KEY: undefined,
    PAYSTACK_PUBLIC_KEY: undefined,
    PAYSTACK_BASE_URL: 'https://api.paystack.co',
    PAYSTACK_CALLBACK_URL: 'https://api.skipa.test/v1/payments/return',
    PAYMENT_EMAIL_DOMAIN: 'pay.skipa.test',
    EXIT_TOKEN_SIGNING_KEYS: [
      {
        kid: 't1',
        privateKeyPem: generateKeyPairSync('ed25519')
          .privateKey.export({ format: 'pem', type: 'pkcs8' })
          .toString(),
      },
    ],
  };
  const crypto = new PiiCrypto(config.PII_ENCRYPTION_KEY, config.PII_HMAC_KEY);
  const paystack = new FakePaystack();
  const hub = new RealtimeHub(urls.platformUrl, logger);
  await hub.start();
  const modules = composeModules({
    config,
    db,
    queue,
    logger,
    now: clock.now,
    paystack,
    hub,
    ...(options.monitoring && { monitoring: options.monitoring }),
  });
  const app = await buildApp({
    logger,
    release: config.RELEASE,
    appOrigins: [ORIGIN],
    platformPool: db.platform,
    pingDatabase: () => db.ping(),
    rateLimitSecret: randomBytes(32),
    auth: modules.auth,
    routes: async (instance) => {
      if (options.onRoute) instance.addHook('onRoute', options.onRoute);
      await modules.routes(instance);
    },
  });
  await app.ready();
  afterAll(async () => {
    await app.close();
    await hub.stop();
    await queue.stop();
    await sql.end();
    await db.close();
  });

  const withClient = (headers: Record<string, string>) => ({
    'x-skipa-client': 'shopper/1.0.0',
    ...headers,
  });

  const h: IdentityHarness = {
    app,
    db,
    sql,
    clock,
    queue,
    modules,
    paystack,
    exitKeys: config.EXIT_TOKEN_SIGNING_KEYS,
    crypto,
    logs,
    async device(client = 'shopper/1.0.0') {
      // A different address per device, so the per-IP limit on /v1/devices only bites in its own test.
      const res = await app.inject({
        method: 'POST',
        url: '/v1/devices',
        remoteAddress: randomIp(),
        headers: { 'x-skipa-client': client },
        payload: { platform: 'web', appVersion: client },
      });
      return res.json<{ deviceToken: string }>().deviceToken;
    },
    // Each request from its own address, so per-IP limits only bite in the tests about them.
    post: (url, body, headers = {}, ip = randomIp()) =>
      app.inject({
        method: 'POST',
        url,
        headers: withClient(headers),
        payload: body as object,
        remoteAddress: ip,
      }),
    get: (url, headers = {}) =>
      app.inject({ method: 'GET', url, headers: withClient(headers), remoteAddress: randomIp() }),
    put: (url, body, headers = {}) =>
      app.inject({
        method: 'PUT',
        url,
        headers: withClient(headers),
        payload: body as object,
        remoteAddress: randomIp(),
      }),
    async lastMessage(to) {
      const { rows } = await sql.query<{ data: { notificationId: string; sealed: string } }>(
        `SELECT data FROM ${PGBOSS_SCHEMA}.job
         WHERE name IN ('notifications.send_sms', 'notifications.send_email')
         ORDER BY created_on DESC`,
      );
      for (const { data } of rows) {
        let message: SealedMessage;
        try {
          message = JSON.parse(
            crypto.decrypt(Buffer.from(data.sealed, 'base64'), sealContext(data.notificationId)),
          ) as SealedMessage;
        } catch {
          continue; // queued by another test file, sealed with its own key
        }
        if (message.to === to) return message;
      }
      return undefined;
    },
    async lastCode(to) {
      const message = await h.lastMessage(to);
      const code = /\b(\d{6})\b/.exec(message?.text ?? '')?.[1];
      if (code === undefined) throw new Error(`no code queued for ${to}`);
      return code;
    },
  };
  return h;
}

/** Insert an organisation, a branch and staff users with plain SQL (platform role). */
export async function staffFixture(sql: pg.Client, tag: string) {
  const one = async (text: string, params: unknown[]) => {
    const { rows } = await sql.query<{ id: string }>(text, params);
    const row = rows[0];
    if (!row) throw new Error('fixture insert returned no row');
    return row.id;
  };
  const org = await one(
    `INSERT INTO organisations (name, legal_name, status, plan, pilot_ends_on)
     VALUES ($1, $1, 'live', 'pilot', '2027-01-15') RETURNING id`,
    [`Org ${tag}`],
  );
  const branch = await one(
    `INSERT INTO branches (organisation_id, code, name, address_line, area, status)
     VALUES ($1, 'LK', $2, '1 Admiralty Way', 'Lekki', 'live') RETURNING id`,
    [org, `Branch ${tag}`],
  );
  const user = async (
    role: string,
    status = 'active',
    organisationId: string | null = org,
  ): Promise<{ id: string; email: string }> => {
    const email = `${role}.${tag}.${randomBytes(3).toString('hex')}@test.skipa`;
    const id = await one(
      `INSERT INTO users (organisation_id, email, name, role, status) VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [organisationId, email, `Test ${role}`, role, status],
    );
    if (role === 'exit_checker' || role === 'store_manager') {
      await sql.query(
        `INSERT INTO user_branches (user_id, branch_id, organisation_id) VALUES ($1, $2, $3)`,
        [id, branch, org],
      );
    }
    return { id, email };
  };
  return { org, branch, user };
}

/** A signed-in staff session created directly (tests of staff features, not of sign-in). */
export async function staffSession(
  sql: pg.Client,
  userId: string,
  surface: 'exit' | 'store' | 'admin' = 'store',
  branchId: string | null = null,
): Promise<{ token: string; headers: Record<string, string> }> {
  const token = randomBytes(32).toString('base64url');
  await sql.query(
    `INSERT INTO sessions (token_hash, subject_type, subject_id, surface, branch_id,
       idle_timeout_seconds, absolute_expires_at, second_step_passed)
     VALUES ($1, 'user', $2, $3, $4, 28800, now() + interval '7 days', true)`,
    [createHash('sha256').update(token).digest(), userId, surface, branchId],
  );
  return {
    token,
    headers: { authorization: `Bearer ${token}`, 'x-skipa-client': `${surface}/1.0.0` },
  };
}
