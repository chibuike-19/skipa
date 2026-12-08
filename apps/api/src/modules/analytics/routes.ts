// Analytics routes: the apps' event ingest (AN-01–03), the store live view (SD-01, SD-04) and the
// super admin overview (SA-02, SA-06).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { AnalyticsService, IngestEvent } from './service.ts';

/** The app sending, and who it is: a device or shopper for the shopper app, else that app's staff. */
function caller(request: FastifyRequest) {
  const { client, deviceId, shopperId, user, session } = request.auth;
  if (!client) throw new AppError('SYS-400', { message: 'X-Skipa-Client header is required' });
  if (client.surface === 'shopper') {
    if (deviceId === undefined && shopperId === undefined)
      throw new AppError('AUTH-001', { message: 'device token required' });
  } else if (!user || session?.surface !== client.surface) {
    throw new AppError(request.auth.sessionError ?? 'AUTH-001', {
      message: `a ${client.surface} session is required`,
    });
  }
  const userAgent = request.headers['user-agent'];
  return {
    app: client.surface,
    appVersion: client.version,
    deviceId: deviceId ?? null,
    shopperId: shopperId ?? null,
    user: client.surface === 'shopper' ? null : (user ?? null),
    userAgent: typeof userAgent === 'string' ? userAgent : undefined,
  };
}

export function analyticsRoutes(analytics: AnalyticsService) {
  return (app: FastifyInstance): Promise<void> => {
    addRoute(
      app,
      'ingestEvents',
      {
        config: {
          // 60 batches a minute per device, shopper or staff member.
          rateLimit: {
            max: 60,
            timeWindow: 60_000,
            keyGenerator: (r: FastifyRequest) =>
              `events:${r.auth.user?.id ?? r.auth.shopperId ?? r.auth.deviceId ?? r.ip}`,
          },
        },
      },
      async (request, reply) => {
        const who = caller(request);
        await analytics.ingest(who, (request.body as { events: IngestEvent[] }).events);
        return reply.code(202).send();
      },
    );

    addRoute(
      app,
      'getLive',
      {
        preHandler: [
          requireSession({ surfaces: ['store'] }),
          requireStaff(),
          requirePermission('live.read'),
        ],
      },
      (request) => {
        const actor = request.auth.user;
        if (!actor) throw new AppError('AUTH-001');
        return analytics.live(actor, (request.query as { branchId?: string }).branchId);
      },
    );
    const liveRead = [
      requireSession({ surfaces: ['store'] }),
      requireStaff(),
      requirePermission('live.read'),
    ];
    addRoute(app, 'listShoppersNow', { preHandler: liveRead }, (request) => {
      const actor = request.auth.user;
      if (!actor) throw new AppError('AUTH-001');
      return analytics.shoppersNow(actor, (request.query as { branchId?: string }).branchId);
    });
    addRoute(app, 'listLiveActivity', { preHandler: liveRead }, (request) => {
      const actor = request.auth.user;
      if (!actor) throw new AppError('AUTH-001');
      const q = request.query as { branchId?: string; since?: string };
      return analytics.activity(actor, q.branchId, q.since);
    });

    addRoute(
      app,
      'getOverview',
      { preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')] },
      () => analytics.overview(),
    );
    return Promise.resolve();
  };
}
