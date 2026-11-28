// Runs job handlers on pg-boss with the conventions of brief §8: each job runs in its own request
// context (job.data.requestId on every log line), failures are logged with their error code, and
// the final failure is reported to GlitchTip.
import type { PgBoss } from 'pg-boss';

import { runWithContext } from './context.ts';
import { AppError } from './errors.ts';
import { uuidv7 } from './ids.ts';
import type { Logger } from './logger.ts';
import { SCHEDULES, type JobData, type JobName } from './queue.ts';
import { captureError } from './sentry.ts';

export interface JobAttempt<N extends JobName> {
  id: string;
  data: JobData<N>;
  retryCount: number;
  retryLimit: number;
}

export type JobHandler<N extends JobName> = (job: JobAttempt<N>) => Promise<void>;

export type JobHandlers = { [N in JobName]?: JobHandler<N> };

export interface WorkSettings {
  /** Seconds between polls; codes need a short one. */
  pollingIntervalSeconds?: number;
  localConcurrency?: number;
}

export async function registerHandlers(
  boss: PgBoss,
  logger: Logger,
  handlers: JobHandlers,
  settings: Partial<Record<JobName, WorkSettings>> = {},
) {
  for (const [name, handler] of Object.entries(handlers) as [
    JobName,
    JobHandler<JobName> | undefined,
  ][]) {
    if (!handler) continue;
    const options = { ...settings[name], batchSize: 1, includeMetadata: true } as const;
    await boss.work<JobData<JobName>, unknown, typeof options>(name, options, async ([job]) => {
      if (!job) return;
      const attempt: JobAttempt<JobName> = {
        id: job.id,
        data: job.data,
        retryCount: job.retryCount,
        retryLimit: job.retryLimit,
      };
      const requestId = job.data.requestId ?? uuidv7();
      await runWithContext({ requestId, route: `job ${name}` }, async () => {
        const started = performance.now();
        try {
          await handler(attempt);
          logger.info(
            {
              event: 'job.completed',
              job: name,
              job_id: job.id,
              duration_ms: Math.round(performance.now() - started),
            },
            'job completed',
          );
        } catch (error) {
          const code = error instanceof AppError ? error.code : 'SYS-500';
          const final = job.retryCount >= job.retryLimit;
          logger[final ? 'error' : 'warn'](
            {
              event: final ? 'job.failed' : 'job.retry',
              job: name,
              job_id: job.id,
              retry_count: job.retryCount,
              code,
              err: error,
            },
            final ? 'job failed' : 'job will retry',
          );
          if (final) captureError(error, { code });
          throw error;
        }
      });
    });
  }
}

/** Registers the cron schedules (brief §8: cron in WAT). Re-registering updates them. */
export async function registerSchedules(boss: PgBoss, handlers: JobHandlers) {
  for (const [name, cron] of Object.entries(SCHEDULES) as [JobName, string][]) {
    if (!handlers[name]) continue;
    await boss.schedule(name, cron, {}, { tz: 'Africa/Lagos' });
  }
}
