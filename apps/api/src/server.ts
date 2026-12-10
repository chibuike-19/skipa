// API process entry point: `node --env-file-if-exists=.env src/server.ts`.
import { buildApp } from './app.ts';
import { composeModules } from './compose.ts';
import { ConfigError, loadConfig } from './platform/config.ts';
import { Database } from './platform/db.ts';
import { R2AssetStore } from './integrations/storage/r2.ts';
import { ErrorIndex, installErrorIndex } from './platform/error-index.ts';
import { createLogger } from './platform/logger.ts';
import { Queue } from './platform/queue.ts';
import { RealtimeHub } from './platform/realtime.ts';
import { RequestStats } from './platform/request-stats.ts';
import { flushSentry, initSentry } from './platform/sentry.ts';

let config;
try {
  config = loadConfig();
} catch (error) {
  // Names and problems only; loadConfig never includes values.
  process.stderr.write(`${error instanceof ConfigError ? error.message : String(error)}\n`);
  process.exit(1);
}

const logger = createLogger(config, 'api');
initSentry(config, 'api');

const db = new Database({
  appUrl: config.DATABASE_URL,
  platformUrl: config.DATABASE_PLATFORM_URL,
  poolMax: config.PG_POOL_MAX,
});
// Enqueue-only pg-boss instance; the worker process runs the jobs.
const queue = Queue.sender(config.DATABASE_URL);
await queue.start();
const hub = new RealtimeHub(config.DATABASE_PLATFORM_URL, logger);
await hub.start();

// Coded errors logged here, and coded web-app errors from the tunnel, feed the Errors screen.
const errorIndex = new ErrorIndex({
  pool: db.platform,
  app: 'api',
  release: config.RELEASE,
  environment: config.APP_ENV,
});
installErrorIndex(errorIndex);

// Brand images (BR-05) go to R2 when it is configured; otherwise to local disk (development).
const r2 =
  config.R2_ACCOUNT_ID !== undefined &&
  config.R2_ACCESS_KEY_ID !== undefined &&
  config.R2_SECRET_ACCESS_KEY !== undefined &&
  config.R2_BUCKET_ASSETS !== undefined
    ? new R2AssetStore({
        accountId: config.R2_ACCOUNT_ID,
        accessKeyId: config.R2_ACCESS_KEY_ID,
        secretAccessKey: config.R2_SECRET_ACCESS_KEY,
        bucket: config.R2_BUCKET_ASSETS,
      })
    : undefined;

const modules = composeModules({
  config,
  db,
  queue,
  logger,
  hub,
  ...(r2 && { assets: r2 }),
  monitoring: {
    frontendDsns: config.SENTRY_FRONTEND_DSNS,
    glitchtipUrl: config.GLITCHTIP_URL,
    grafanaUrl: config.GRAFANA_URL,
    errorIndex,
  },
});

const requestStats = new RequestStats({ pool: db.platform, logger });
requestStats.start();

const app = await buildApp({
  logger,
  release: config.RELEASE,
  appOrigins: config.APP_ORIGINS,
  platformPool: db.platform,
  pingDatabase: () => db.ping(),
  queueStatus: async () => ((await queue.boss.isInstalled()) ? 'ok' : 'not_installed'),
  paymentsAvailable: async () => (await modules.payments.availability.state()).available,
  rateLimitSecret: Buffer.from(config.PII_HMAC_KEY, 'base64'),
  auth: modules.auth,
  routes: modules.routes,
  requestStats,
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ event: 'process.shutdown', signal }, 'shutting down');
  await app.close();
  await requestStats.stop();
  installErrorIndex(undefined);
  await errorIndex.flush();
  await hub.stop();
  await queue.stop();
  await db.close();
  await flushSentry();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ host: '0.0.0.0', port: config.PORT });
logger.info({ event: 'process.started', port: config.PORT }, 'api listening');
