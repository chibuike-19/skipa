// Worker process entry point: `node --env-file-if-exists=.env src/worker.ts` (brief §4, §8).
// Runs as skipa_platform. pg-boss's schema and queues are created by `pnpm db:migrate`.
import { PgBoss } from 'pg-boss';

import { createMessaging } from './integrations/messaging.ts';
import { PosthogHttp } from './integrations/posthog.ts';
import { createAnalyticsJobs } from './modules/analytics/jobs.ts';
import { createNotificationJobs } from './modules/notifications/jobs.ts';
import { ConfigError, loadConfig } from './platform/config.ts';
import { PiiCrypto } from './platform/crypto.ts';
import { Database } from './platform/db.ts';
import { ErrorIndex, installErrorIndex } from './platform/error-index.ts';
import { createLogger } from './platform/logger.ts';
import { PGBOSS_SCHEMA, Queue } from './platform/queue.ts';
import { flushSentry, initSentry } from './platform/sentry.ts';
import {
  registerHandlers,
  registerSchedules,
  type JobHandlers,
} from './platform/worker-runtime.ts';
import { composeModules } from './compose.ts';
import { emailAssetsUrl } from './modules/notifications/email-assets.ts';

let config;
try {
  config = loadConfig();
} catch (error) {
  process.stderr.write(`${error instanceof ConfigError ? error.message : String(error)}\n`);
  process.exit(1);
}

const logger = createLogger(config, 'worker');
initSentry(config, 'worker');

const db = new Database({
  appUrl: config.DATABASE_URL,
  platformUrl: config.DATABASE_PLATFORM_URL,
  poolMax: config.PG_POOL_MAX,
  applicationName: 'skipa-worker',
});

// Coded job failures and alerts logged by the worker feed the Errors screen (ER-11).
const errorIndex = new ErrorIndex({
  pool: db.platform,
  app: 'worker',
  release: config.RELEASE,
  environment: config.APP_ENV,
});
installErrorIndex(errorIndex);

const boss = new PgBoss({
  connectionString: config.DATABASE_PLATFORM_URL,
  schema: PGBOSS_SCHEMA,
  application_name: 'skipa-worker-queue',
  max: 5,
  migrate: false,
  createSchema: false,
  instanceName: `worker-${config.RELEASE}`,
});
boss.on('error', (error) => {
  logger.error({ event: 'queue.error', code: 'SYS-002', err: error }, 'pg-boss error');
});
await boss.start();
const queue = new Queue(boss);

const crypto = new PiiCrypto(config.PII_ENCRYPTION_KEY, config.PII_HMAC_KEY);
const messaging = createMessaging(config);

const modules = composeModules({ config, db, queue, logger });
const handlers: JobHandlers = {
  ...createNotificationJobs({
    db,
    queue,
    crypto,
    logger,
    sms: messaging.sms,
    email: messaging.email,
    emailBudget: {
      dailyLimit: config.EMAIL_DAILY_LIMIT,
      monthlyLimit: config.EMAIL_MONTHLY_LIMIT,
      dailyReserve: config.EMAIL_DAILY_RESERVE,
    },
    smsAllowlist: config.APP_ENV === 'staging' ? config.SMS_ALLOWLIST : [],
    telegram: messaging.telegram,
    platformAlertEmail: config.PLATFORM_ALERT_EMAIL,
    adminAppUrl: config.ADMIN_APP_URL,
    emailAssetsUrl: emailAssetsUrl(config.PUBLIC_API_URL),
  }),
  ...createAnalyticsJobs({
    db,
    logger,
    posthog:
      config.POSTHOG_API_KEY !== undefined && config.POSTHOG_HOST !== undefined
        ? new PosthogHttp({ apiKey: config.POSTHOG_API_KEY, host: config.POSTHOG_HOST })
        : undefined,
    monthlyCap: config.POSTHOG_MONTHLY_CAP,
  }),
  'exports.build': async (job) => {
    await modules.exports.build(job.data.exportId);
  },
  'privacy.process_requests': async () => {
    await modules.privacy.processRequests();
  },
  'privacy.retention_purge': async () => {
    await modules.privacy.retentionPurge();
  },
  'privacy.store_offboarding': async (job) => {
    const { organisationId, requestedBy } = job.data;
    if (organisationId === undefined) await modules.privacy.runOffboardings();
    else await modules.privacy.startOffboarding(organisationId, requestedBy);
  },
  'reports.weekly_loss': async (job) => {
    if (job.data.organisationId === undefined) await modules.reporting.scheduleWeeklyLoss();
    else await modules.reporting.sendWeeklyLoss(job.data.organisationId);
  },
  'notifications.daily_summary': async (job) => {
    const { organisationId, date } = job.data;
    if (organisationId === undefined || date === undefined) await modules.summary.schedule();
    else await modules.summary.send(organisationId, date);
  },
  'invites.expire': async () => {
    await modules.staff.expireInvites();
  },
  'catalogue.rebuild_snapshot': async (job) => {
    await modules.catalogue.rebuildSnapshot(job.data.branchId);
  },
  'catalogue.stale_price_check': async () => {
    await modules.catalogue.staleCheck();
  },
  'pos.import_file': async (job) => {
    await modules.pos.processFile(job.data.posFileId);
  },
  'sessions.timeout': async () => {
    await modules.shopping.timeOutIdleSessions();
  },
  'payments.verify': async (job) => {
    await modules.payments.confirmations.verifyAttempt(job.data.attemptId);
  },
  'payments.process_webhook': async (job) => {
    await modules.payments.processWebhook(job.data.eventId);
  },
  'exit.checker_signals': async () => {
    await modules.exit.computeCheckerSignals();
  },
  'stars.award': async (job) => {
    await modules.stars.award(job.data.orderId);
  },
  'stars.reverse': async (job) => {
    await modules.stars.reverse(job.data.orderId, job.data.reason);
  },
  'support.sla_watch': async () => {
    await modules.support.watchFirstReplies();
  },
  'monitoring.backup_watch': async () => {
    await modules.monitoring.backupWatch();
  },
  'monitoring.critical_watch': async () => {
    await modules.monitoring.criticalWatch();
  },
  'disputes.respond': async (job) => {
    await modules.disputes.respond(job.data.disputeId);
  },
  'disputes.deadline_watch': async () => {
    await modules.disputes.watchDeadlines();
  },
  'refunds.record_reminder': async () => {
    await modules.refunds.remindUnrecorded();
  },
  'exit.abandon_open_checks': async () => {
    await modules.exit.abandonOpenChecks();
  },
  'payments.sweep_pending': async () => {
    await modules.payments.confirmations.sweep();
  },
  'recon.fetch_settlements': async () => {
    await modules.recon.fetchSettlements();
  },
  'recon.billing_monthly': async (job) => {
    await modules.recon.billMonth(job.data.month);
  },
  'recon.daily': async (job) => {
    const { organisationId, date, trigger } = job.data;
    if (organisationId === undefined || date === undefined) await modules.recon.scheduleDaily();
    else await modules.recon.runDaily(organisationId, date, trigger ?? 'schedule');
  },
  'pos.build_daily_files': async (job) => {
    const { organisationId, date } = job.data;
    if (organisationId === undefined || date === undefined) await modules.pos.scheduleDailyFiles();
    else await modules.pos.buildDailyFiles(organisationId, date);
  },
  'pos.post': async (job) => {
    if (job.data.postingId === undefined) await modules.pos.dispatchPostings();
    else await modules.pos.post(job.data.postingId);
  },
  'pos.pull_catalogue': async (job) => {
    if (job.data.organisationId === undefined) await modules.pos.schedulePulls();
    else await modules.pos.pullCatalogue(job.data.organisationId);
  },
};
await registerHandlers(boss, logger, handlers, {
  // Sign-in codes: poll every second so a code arrives within a few seconds.
  'notifications.send_sms': { pollingIntervalSeconds: 1, localConcurrency: 4 },
  'notifications.send_email': { pollingIntervalSeconds: 1, localConcurrency: 2 },
  'notifications.sms_delivery_check': { pollingIntervalSeconds: 2 },
  // A receipt within 5 s of Paystack confirming (8.5 AC): poll the payment queues every second.
  'payments.verify': { pollingIntervalSeconds: 1, localConcurrency: 4 },
  'payments.process_webhook': { pollingIntervalSeconds: 1, localConcurrency: 4 },
});
await registerSchedules(boss, handlers);

// payments.availability (NF-05): a 30-second tick in this process; an advisory lock inside the
// tick keeps several workers from acting at once.
const availabilityTick = setInterval(() => {
  modules.payments.availability.tick().catch((error: unknown) => {
    logger.error({ event: 'payments.availability_tick_failed', err: error }, 'breaker tick failed');
  });
}, 30_000);

// exit.heartbeat_monitor (NF-26): a 15-second tick; an advisory lock keeps it to one worker.
const heartbeatTick = setInterval(() => {
  modules.exit.monitorHeartbeats().catch((error: unknown) => {
    logger.error(
      { event: 'exit.heartbeat_monitor_failed', err: error },
      'heartbeat monitor failed',
    );
  });
}, 15_000);
logger.info({ event: 'process.started' }, 'worker running');

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ event: 'process.shutdown', signal }, 'shutting down');
  clearInterval(availabilityTick);
  clearInterval(heartbeatTick);
  await queue.stop();
  installErrorIndex(undefined);
  await errorIndex.flush();
  await db.close();
  await flushSentry();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
