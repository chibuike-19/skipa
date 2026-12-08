// Reconciliation routes (PO-07, PO-08, PY-13, 12.4, SA-08): days, items, resolve, retry, payout
// report and the super admin's monthly billing.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { ReconService } from './service.ts';

function actorOf(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return actor;
}

const itemParam = (request: FastifyRequest) => (request.params as { itemId: string }).itemId;

export function reconRoutes(recon: ReconService) {
  return (app: FastifyInstance): Promise<void> => {
    // RBAC (packages/domain/rbac.ts): managers and head office read; head office resolves.
    const store = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['store'] }),
      requireStaff(),
      requirePermission(permission),
    ];

    addRoute(app, 'listReconDays', { preHandler: store('recon.read') }, (request) =>
      recon.listDays(
        actorOf(request),
        request.query as { from?: string; to?: string; branchId?: string },
      ),
    );

    addRoute(app, 'listReconItems', { preHandler: store('recon.read') }, (request) =>
      recon.listItems(
        actorOf(request),
        request.query as { date?: string; status?: string; cursor?: string },
      ),
    );

    addRoute(app, 'resolveReconItem', { preHandler: store('recon.resolve') }, (request) =>
      recon.resolveItem(
        { actor: actorOf(request), ip: request.ip },
        itemParam(request),
        (request.body as { reason: string }).reason,
      ),
    );

    addRoute(app, 'retryPosting', { preHandler: store('recon.read') }, async (request, reply) => {
      await recon.retryItem(actorOf(request), itemParam(request));
      return reply.code(202).send();
    });

    // SA-08: the super admin's billing (support agents read it too).
    addRoute(
      app,
      'listBilling',
      { preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')] },
      (request) => recon.listBilling((request.query as { month?: string }).month),
    );

    addRoute(
      app,
      'listPlatformRecon',
      { preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')] },
      (request) => recon.platformDays((request.query as { date?: string }).date),
    );

    addRoute(
      app,
      'listAdminReconItems',
      { preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')] },
      (request) =>
        recon.adminItems(
          request.query as {
            status?: string;
            organisationId?: string;
            cause?: string;
            cursor?: string;
          },
        ),
    );
    addRoute(
      app,
      'runPlatformRecon',
      { preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.billing')] },
      async (request, reply) => {
        const queued = await recon.adminRun(
          { actor: actorOf(request), ip: request.ip },
          request.body as { date: string; organisationId?: string | null },
        );
        reply.code(202);
        return queued;
      },
    );

    addRoute(app, 'getReconSummary', { preHandler: store('recon.read') }, (request) =>
      recon.summary(actorOf(request), request.query as { branchId?: string }),
    );
    addRoute(app, 'getPayoutReport', { preHandler: store('payouts.read') }, (request) =>
      recon.payoutReport(actorOf(request), (request.params as { date: string }).date),
    );
    return Promise.resolve();
  };
}
