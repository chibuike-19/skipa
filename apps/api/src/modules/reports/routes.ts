// Report routes: store analytics (13.3), platform analytics (13.4) and the loss programme for pilot
// stores (SD-07, CT-08, D-21).
import type { PlatformReport, StoreReport } from '@skipa/domain/reports';
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { ReportsService } from './service.ts';

function actorOf(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return actor;
}

type Query = { from?: string; to?: string; branchId?: string; granularity?: string };

export function reportRoutes(reports: ReportsService) {
  return (app: FastifyInstance): Promise<void> => {
    const store = [
      requireSession({ surfaces: ['store'] }),
      requireStaff(),
      requirePermission('live.read'),
    ];
    const admin = [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')];

    addRoute(app, 'getStoreReport', { preHandler: store }, (request) =>
      reports.storeReport(
        actorOf(request),
        (request.params as { report: StoreReport }).report,
        request.query as Query,
      ),
    );
    addRoute(app, 'getPlatformReport', { preHandler: admin }, (request) =>
      reports.platformReport(
        (request.params as { report: PlatformReport }).report,
        request.query as Query,
      ),
    );
    addRoute(app, 'getLossReport', { preHandler: store }, (request) =>
      reports.lossReport(actorOf(request), request.query as { weekStart?: string }),
    );
    addRoute(app, 'recordLossCount', { preHandler: store }, async (request, reply) => {
      await reports.recordLossCount(
        actorOf(request),
        request.body as {
          branchId: string;
          categoryId: string;
          weekStart: string;
          lossKobo: number;
        },
      );
      return reply.code(201).send();
    });
    addRoute(app, 'recordBaseline', { preHandler: store }, async (request, reply) => {
      await reports.recordBaseline(
        { actor: actorOf(request) },
        request.body as Parameters<ReportsService['recordBaseline']>[1],
      );
      return reply.code(201).send();
    });
    return Promise.resolve();
  };
}
