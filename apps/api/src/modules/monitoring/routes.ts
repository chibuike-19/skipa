// GET /health/live and /health/ready (contract: Health schema; NF-01, ER-09).
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { AppError } from '../../platform/errors.ts';

export const healthSchema = z
  .object({
    status: z.enum(['ok', 'degraded', 'down']),
    checks: z.record(z.string(), z.string()).optional(),
    release: z.string().optional(),
  })
  .strict();

export interface HealthDeps {
  release: string;
  pingDatabase: () => Promise<void>;
  /** pg-boss state: 'ok', or 'not_installed' before the first migration with pg-boss. */
  queueStatus?: () => Promise<'ok' | 'not_installed'>;
}

export const healthRoutes: FastifyPluginAsyncZod<HealthDeps> = (app, deps) => {
  app.get('/health/live', { schema: { response: { 200: healthSchema } } }, () =>
    Promise.resolve({ status: 'ok' as const, release: deps.release }),
  );

  app.get('/health/ready', { schema: { response: { 200: healthSchema } } }, async () => {
    try {
      await deps.pingDatabase();
    } catch (cause) {
      throw new AppError('SYS-001', { message: 'database not reachable', cause });
    }
    // Without a queue (unit-level app tests) readiness is about the database alone.
    const queue = deps.queueStatus ? await deps.queueStatus() : 'not_installed';
    const degraded = deps.queueStatus !== undefined && queue !== 'ok';
    return {
      status: degraded ? ('degraded' as const) : ('ok' as const),
      release: deps.release,
      // The Paystack breaker (M2) is reported once it exists.
      checks: { database: 'ok', queue, paystack: 'not_configured' },
    };
  });
  return Promise.resolve();
};
