// GET /health/live and /health/ready (contract: Health schema; NF-01, ER-09), and the /v1 routes:
// the super admin Errors and Service health screens (ER-09, ER-11) and the Sentry tunnel (ER-01).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { requirePermission, requireSession } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { MonitoringService } from './service.ts';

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
  /** The Paystack breaker (NF-05): false while payments are unavailable. */
  paymentsAvailable?: () => Promise<boolean>;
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
    // Paystack being down is reported, not a reason to restart the API: shoppers are told to pay
    // at the till (NF-05), so readiness stays 'ok' and the status is 'degraded'.
    const paystack = deps.paymentsAvailable
      ? (await deps.paymentsAvailable())
        ? 'ok'
        : 'unavailable'
      : 'not_configured';
    const degraded =
      (deps.queueStatus !== undefined && queue !== 'ok') || paystack === 'unavailable';
    return {
      status: degraded ? ('degraded' as const) : ('ok' as const),
      release: deps.release,
      checks: { database: 'ok', queue, paystack },
    };
  });
  return Promise.resolve();
};

/** The /v1 monitoring routes; the tunnel parses its own body, so it gets its own scope. */
export function monitoringRoutes(monitoring: MonitoringService) {
  return async (app: FastifyInstance): Promise<void> => {
    await app.register((admin: FastifyInstance) => {
      const guard = [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')];
      addRoute(admin, 'listErrors', { preHandler: guard }, (request) =>
        monitoring.listErrors(request.query as Parameters<MonitoringService['listErrors']>[0]),
      );
      addRoute(admin, 'getServiceHealth', { preHandler: guard }, () => monitoring.serviceHealth());
      addRoute(admin, 'getErrorsSummary', { preHandler: guard }, (request) =>
        monitoring.errorsSummary(request.query as { from?: string }),
      );
      addRoute(admin, 'getLatestError', { preHandler: guard }, (request) =>
        monitoring.latestError(
          (request.params as { code: string }).code,
          request.query as { organisationId?: string },
        ),
      );
      addRoute(
        admin,
        'resolveError',
        {
          preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.config')],
        },
        (request) => {
          const actor = request.auth.user;
          if (!actor) throw new AppError('AUTH-001');
          return monitoring.resolveError(
            actor,
            (request.params as { code: string }).code,
            request.body as { release: string; note?: string | null },
          );
        },
      );
      return Promise.resolve();
    });
    await app.register((tunnel: FastifyInstance) => {
      // The SDK posts text/plain (or x-sentry-envelope): keep the raw bytes.
      tunnel.removeAllContentTypeParsers();
      tunnel.addContentTypeParser(
        '*',
        { parseAs: 'buffer', bodyLimit: 1_048_576 },
        (_req, body, done) => {
          done(null, body);
        },
      );
      addRoute(
        tunnel,
        'sentryTunnel',
        {
          config: {
            rateLimit: {
              max: 60,
              timeWindow: 60_000,
              keyGenerator: (r: FastifyRequest) => `tunnel:${r.ip}`,
            },
          },
        },
        async (request, reply) => {
          const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
          await monitoring.tunnel(body);
          return reply.code(200).send();
        },
      );
      return Promise.resolve();
    });
  };
}
