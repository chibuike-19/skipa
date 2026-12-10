// Background jobs on pg-boss (brief §8, AD §6.10). No Redis: jobs live in the `pgboss` schema of
// the same database, so a job can be enqueued in the same transaction as the state change that
// causes it (brief §13) and is never sent for a change that rolled back.
//
// Who does what:
//   db:migrate (owner role)  installs or upgrades the pgboss schema, creates every queue in JOBS
//                            and grants the runtime roles access (db/pgboss.ts).
//   API (skipa_app)          enqueues only, inside its request transaction (Queue.enqueue).
//   worker (skipa_platform)  runs handlers, cron and maintenance (worker.ts).
import { PgBoss, type Db, type QueueOptions, type SendOptions } from 'pg-boss';

import { currentRequestId } from './context.ts';
import type { Tx } from './db.ts';
import { uuidv7 } from './ids.ts';

export const PGBOSS_SCHEMA = 'pgboss';

type JobDefinition = QueueOptions;

/**
 * Every queue, with retries and timeouts from brief §8. Retries always back off (AD §6.10).
 * A job added here is created by the next `pnpm db:migrate`.
 */
export const JOBS = {
  // Codes, invites and alerts carry their content sealed (see notifications/jobs.ts); finished
  // jobs are deleted after an hour so even the sealed copy does not linger.
  'notifications.send_sms': {
    retryLimit: 3,
    expireInSeconds: 20,
    retryDelay: 2,
    deleteAfterSeconds: 3_600,
  },
  'notifications.send_email': {
    retryLimit: 5,
    expireInSeconds: 20,
    retryDelay: 5,
    deleteAfterSeconds: 3_600,
  },
  // 60 s after a code SMS: no delivery report (or a failed one) → resend through the failover
  // provider (AD §6.9).
  'notifications.sms_delivery_check': {
    retryLimit: 3,
    expireInSeconds: 20,
    retryDelay: 2,
    deleteAfterSeconds: 3_600,
  },
  // AD §9.2, AN-11: partitions three months ahead, dropped after 24; PostHog copy every 5 min.
  // SD-05: built on request; a failure is recorded on the export for the requester to see.
  'exports.build': {
    retryLimit: 2,
    expireInSeconds: 900,
    retryDelay: 30,
    deleteAfterSeconds: 604_800,
  },
  'reports.weekly_loss': {
    retryLimit: 3,
    expireInSeconds: 600,
    retryDelay: 60,
    deleteAfterSeconds: 604_800,
  },
  'analytics.partitions_maintain': {
    retryLimit: 3,
    expireInSeconds: 120,
    deleteAfterSeconds: 604_800,
  },
  'analytics.forward_posthog': { retryLimit: 0, expireInSeconds: 240, deleteAfterSeconds: 86_400 },
  // AD-05: Telegram for the Skipa team; after the last retry the alert is emailed instead.
  'notifications.send_telegram': {
    retryLimit: 3,
    expireInSeconds: 20,
    retryDelay: 5,
    deleteAfterSeconds: 86_400,
  },
  // AD §6.9: critical alerts re-sent every 30 min while open; medium/low as an 08:00 digest.
  'notifications.daily_summary': {
    retryLimit: 3,
    expireInSeconds: 600,
    retryDelay: 60,
    deleteAfterSeconds: 604_800,
  },
  'alerts.renotify': { retryLimit: 1, expireInSeconds: 60, deleteAfterSeconds: 3_600 },
  'alerts.digest': { retryLimit: 3, expireInSeconds: 120, deleteAfterSeconds: 604_800 },
  'invites.expire': { retryLimit: 3, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  'catalogue.rebuild_snapshot': { retryLimit: 5, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  'catalogue.stale_price_check': { retryLimit: 3, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  'pos.import_file': {
    retryLimit: 3,
    expireInSeconds: 600,
    retryDelay: 10,
    deleteAfterSeconds: 604_800,
  },
  // A failed pull is recorded and the next 5-minute run tries again (AD §6.7), so no retries.
  'sessions.timeout': { retryLimit: 3, expireInSeconds: 60, deleteAfterSeconds: 3_600 },
  'pos.pull_catalogue': { retryLimit: 0, expireInSeconds: 240, deleteAfterSeconds: 86_400 },
  // PO-05: retries are the posting's own backoff (next_attempt_at, 1/2/5/10 min, then every
  // 10 min for 24 h), picked up by the minute dispatch, so the job itself never retries.
  'pos.post': { retryLimit: 0, expireInSeconds: 30, deleteAfterSeconds: 86_400 },
  // PO-03, PO-06: sales/refunds file and shift-close at 23:30 WAT, ready for upload by 09:00.
  // AD §6.8: settlements hourly 07:00–21:00 WAT; the three-way match at 02:00 and on payout.
  'recon.fetch_settlements': {
    retryLimit: 5,
    expireInSeconds: 300,
    retryDelay: 60,
    deleteAfterSeconds: 604_800,
  },
  'recon.billing_monthly': {
    retryLimit: 3,
    expireInSeconds: 1_800,
    retryDelay: 60,
    deleteAfterSeconds: 2_592_000,
  },
  'recon.daily': {
    retryLimit: 3,
    expireInSeconds: 1_800,
    retryDelay: 60,
    deleteAfterSeconds: 604_800,
  },
  'pos.build_daily_files': {
    retryLimit: 5,
    expireInSeconds: 600,
    retryDelay: 60,
    deleteAfterSeconds: 604_800,
  },
  // Payment confirmation (AD §6.6). Each is idempotent: state is checked under the order lock.
  'payments.verify': { retryLimit: 3, expireInSeconds: 15, deleteAfterSeconds: 604_800 },
  'payments.process_webhook': {
    retryLimit: 5,
    expireInSeconds: 30,
    retryDelay: 5,
    deleteAfterSeconds: 604_800,
  },
  'payments.sweep_pending': { retryLimit: 3, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  'exit.abandon_open_checks': { retryLimit: 3, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  'exit.checker_signals': { retryLimit: 3, expireInSeconds: 600, deleteAfterSeconds: 604_800 },
  'refunds.record_reminder': { retryLimit: 3, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  // PY-09: evidence within Paystack's 16-hour window; the deadline watch alerts if this keeps failing.
  'disputes.respond': {
    retryLimit: 5,
    expireInSeconds: 120,
    retryDelay: 30,
    deleteAfterSeconds: 604_800,
  },
  'disputes.deadline_watch': { retryLimit: 3, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  'support.sla_watch': { retryLimit: 3, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  // AD §12.6: WAL archive age and last backup / restore drill (SYS-004, SYS-005).
  'monitoring.backup_watch': { retryLimit: 1, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  // AD §10.5 critical rules: payment success, receipt invariant, API 5xx, disk.
  'monitoring.critical_watch': { retryLimit: 0, expireInSeconds: 50, deleteAfterSeconds: 3_600 },
  // ST-01, ST-06: idempotent (one ledger row per order and reason).
  'stars.award': { retryLimit: 5, expireInSeconds: 30, deleteAfterSeconds: 86_400 },
  'stars.reverse': { retryLimit: 5, expireInSeconds: 30, deleteAfterSeconds: 86_400 },
  // NF-16, NF-17, AD §7.6: shopper exports and deletions, retention, store offboarding.
  'privacy.process_requests': {
    retryLimit: 3,
    expireInSeconds: 1_800,
    retryDelay: 60,
    deleteAfterSeconds: 604_800,
  },
  'privacy.retention_purge': {
    retryLimit: 3,
    expireInSeconds: 3_600,
    retryDelay: 60,
    deleteAfterSeconds: 604_800,
  },
  'privacy.store_offboarding': {
    retryLimit: 3,
    expireInSeconds: 3_600,
    retryDelay: 60,
    deleteAfterSeconds: 2_592_000,
  },
} as const satisfies Record<string, JobDefinition>;

/** Cron jobs (brief §8), evaluated in WAT. The worker registers them at start. */
export const SCHEDULES: Partial<Record<JobName, string>> = {
  'invites.expire': '0 * * * *',
  'analytics.partitions_maintain': '0 1 * * *',
  // SD-07, D-21: Mondays 08:00 WAT, pilot stores only.
  'reports.weekly_loss': '0 8 * * 1',
  'analytics.forward_posthog': '*/5 * * * *',
  'alerts.renotify': '*/5 * * * *',
  'notifications.daily_summary': '30 21 * * *',
  'alerts.digest': '0 8 * * *',
  'catalogue.stale_price_check': '*/15 * * * *',
  'pos.pull_catalogue': '*/5 * * * *',
  'pos.post': '* * * * *',
  'pos.build_daily_files': '30 23 * * *',
  'recon.fetch_settlements': '0 7-21 * * *',
  'recon.daily': '0 2 * * *',
  'recon.billing_monthly': '0 3 1 * *',
  'sessions.timeout': '* * * * *',
  'payments.sweep_pending': '*/5 * * * *',
  'exit.abandon_open_checks': '*/5 * * * *',
  'exit.checker_signals': '0 6 * * *',
  'refunds.record_reminder': '0 * * * *',
  'disputes.deadline_watch': '*/15 * * * *',
  // HP-12: only alerts while the branch is open (checked per ticket).
  'support.sla_watch': '*/5 * * * *',
  'monitoring.backup_watch': '*/5 * * * *',
  'monitoring.critical_watch': '* * * * *',
  'privacy.process_requests': '0 * * * *',
  'privacy.retention_purge': '30 3 * * *',
  // NF-17: also enqueued when a store is ended; the daily run catches any missed start and
  // carries out offboardings that have reached their 30 days.
  'privacy.store_offboarding': '0 4 * * *',
};

export type JobName = keyof typeof JOBS;

/** Payload of each job. `requestId` is added by Queue.enqueue (AD §10.2). */
export interface JobPayloads {
  'notifications.send_sms': { notificationId: string; sealed: string };
  'notifications.send_email': { notificationId: string; sealed: string };
  'notifications.sms_delivery_check': { notificationId: string; sealed: string };
  'exports.build': { exportId: string };
  /** Without an organisation (the Monday run): one job per pilot store. */
  'reports.weekly_loss': { organisationId?: string };
  'analytics.partitions_maintain': Record<string, never>;
  'analytics.forward_posthog': Record<string, never>;
  'notifications.send_telegram': { alertId: string };
  'alerts.renotify': Record<string, never>;
  /** Without an organisation (the 21:30 run): one job per store for today's WAT date. */
  'notifications.daily_summary': { organisationId?: string; date?: string };
  'alerts.digest': Record<string, never>;
  'invites.expire': Record<string, never>;
  'catalogue.rebuild_snapshot': { branchId: string };
  'catalogue.stale_price_check': Record<string, never>;
  'pos.import_file': { posFileId: string };
  /** Without an organisation (the cron run): one pull job per API-mode organisation. */
  'pos.pull_catalogue': { organisationId?: string };
  /** Without a posting (the minute run): one job per due posting. */
  'pos.post': { postingId?: string };
  /** Without an organisation (the cron run): one job per organisation for today's WAT date. */
  'pos.build_daily_files': { organisationId?: string; date?: string };
  'recon.fetch_settlements': Record<string, never>;
  /** Without a month (the cron run on the 1st): the month before. */
  'recon.billing_monthly': { month?: string };
  /** Without an organisation (the 02:00 run): yesterday and still-open days, per organisation. */
  'recon.daily': {
    organisationId?: string;
    date?: string;
    trigger?: 'schedule' | 'payout_arrived' | 'manual';
  };
  'sessions.timeout': Record<string, never>;
  /** +10 s, +30 s, +2 min, +10 min after initialise; also from the sweep and the return URL. */
  'payments.verify': { attemptId: string };
  'payments.process_webhook': { eventId: string };
  'payments.sweep_pending': Record<string, never>;
  'exit.abandon_open_checks': Record<string, never>;
  'exit.checker_signals': Record<string, never>;
  'refunds.record_reminder': Record<string, never>;
  'disputes.respond': { disputeId: string };
  'disputes.deadline_watch': Record<string, never>;
  'support.sla_watch': Record<string, never>;
  'monitoring.backup_watch': Record<string, never>;
  'monitoring.critical_watch': Record<string, never>;
  'stars.award': { orderId: string };
  'stars.reverse': { orderId: string; reason: 'refund_reversal' | 'chargeback_reversal' };
  'privacy.process_requests': Record<string, never>;
  'privacy.retention_purge': Record<string, never>;
  /**
   * With an organisation (a super admin just ended the store): open its offboarding and queue the
   * store's exports as that admin. Without (the daily run): start any missed, finish any due.
   */
  'privacy.store_offboarding': { organisationId?: string; requestedBy?: string };
}

/** Cron jobs carry no requestId; the worker gives each run its own. */
export type JobData<N extends JobName> = JobPayloads[N] & { requestId?: string };

export function queueOptions(name: JobName): QueueOptions {
  const definition: JobDefinition = JOBS[name];
  return { retryBackoff: true, ...definition };
}

/** pg-boss runs its SQL on the caller's transaction connection. */
export function txDb(tx: Tx): Db {
  return {
    executeSql: async (text, values) => tx.$client.query(text, values),
  };
}

export type EnqueueOptions = Omit<SendOptions, 'db'>;

/** The enqueue side, used by services. */
export interface Enqueuer {
  enqueue<N extends JobName>(
    tx: Tx,
    name: N,
    data: JobPayloads[N],
    options?: EnqueueOptions,
  ): Promise<string | null>;
}

export class Queue implements Enqueuer {
  readonly boss: PgBoss;

  constructor(boss: PgBoss) {
    this.boss = boss;
  }

  /**
   * A pg-boss instance that only sends: no maintenance, cron or instance registry. The worker
   * process makes its own instance with those switched on.
   */
  static sender(connectionString: string, applicationName = 'skipa-api-queue'): Queue {
    return new Queue(
      new PgBoss({
        connectionString,
        schema: PGBOSS_SCHEMA,
        application_name: applicationName,
        max: 2,
        migrate: false,
        createSchema: false,
        supervise: false,
        schedule: false,
        registerInstance: false,
      }),
    );
  }

  async start(): Promise<void> {
    await this.boss.start();
  }

  async stop(): Promise<void> {
    await this.boss.stop({ graceful: true, timeout: 10_000 });
  }

  /** Enqueue in the caller's transaction: the job exists only if the transaction commits. */
  async enqueue<N extends JobName>(
    tx: Tx,
    name: N,
    data: JobPayloads[N],
    options: EnqueueOptions = {},
  ): Promise<string | null> {
    const requestId = currentRequestId() ?? uuidv7();
    return this.boss.send(name, { ...data, requestId }, { ...options, db: txDb(tx) });
  }
}
