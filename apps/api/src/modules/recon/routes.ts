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
    const guard = [requireSession({ surfaces: ['store'] }), requireStaff()];

    addRoute(app, 'listReconDays', { preHandler: guard }, (request) =>
      recon.listDays(
        actorOf(request),
        request.query as { from?: string; to?: string; branchId?: string },
      ),
    );

    addRoute(app, 'listReconItems', { preHandler: guard }, (request) =>
      recon.listItems(
        actorOf(request),
        request.query as { date?: string; status?: string; cursor?: string },
      ),
    );

    addRoute(app, 'resolveReconItem', { preHandler: guard }, (request) =>
      recon.resolveItem(
        { actor: actorOf(request), ip: request.ip },
        itemParam(request),
        (request.body as { reason: string }).reason,
      ),
    );

    addRoute(app, 'retryPosting', { preHandler: guard }, async (request, reply) => {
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

    addRoute(app, 'getPayoutReport', { preHandler: guard }, (request) =>
      recon.payoutReport(actorOf(request), (request.params as { date: string }).date),
    );
    return Promise.resolve();
  };
}
