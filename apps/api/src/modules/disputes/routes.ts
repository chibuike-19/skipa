// Chargeback routes (PY-09, AD-09): the store's chargeback list; the super admin's disputes,
// manual evidence re-send, the chargeback reserve and what stores owe.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, type StaffIdentity } from '../../platform/auth.ts';
import { addRoute } from '../../platform/route.ts';
import type { DisputesService } from './service.ts';

const staff = (request: FastifyRequest) => request.auth.user as StaffIdentity;
type ListQuery = { status?: string; cursor?: string; branchId?: string };

export function disputeRoutes(disputes: DisputesService) {
  return (app: FastifyInstance): Promise<void> => {
    const admin = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(permission),
    ];

    addRoute(
      app,
      'listStoreDisputes',
      { preHandler: [requireSession({ surfaces: ['store'] }), requirePermission('recon.read')] },
      (request) => disputes.listForStore(staff(request), request.query as ListQuery),
    );

    addRoute(app, 'listDisputes', { preHandler: admin('admin.read') }, (request) =>
      disputes.listAll(request.query as ListQuery),
    );

    addRoute(
      app,
      'resubmitEvidence',
      {
        preHandler: admin('admin.billing'),
        config: {
          idempotency: { subject: (r: FastifyRequest) => `user:${r.auth.user?.id ?? 'none'}` },
        },
      },
      async (request, reply) => {
        const { disputeId } = request.params as { disputeId: string };
        const dispute = await disputes.resubmit(staff(request), disputeId);
        reply.code(202);
        return dispute;
      },
    );

    addRoute(app, 'getReserve', { preHandler: admin('admin.read') }, () => disputes.reserve());

    addRoute(
      app,
      'addReserveEntry',
      { preHandler: admin('admin.billing') },
      async (request, reply) => {
        const summary = await disputes.addReserveEntry(
          staff(request),
          request.body as Parameters<DisputesService['addReserveEntry']>[1],
        );
        reply.code(201);
        return summary;
      },
    );

    addRoute(app, 'listReceivables', { preHandler: admin('admin.read') }, () =>
      disputes.receivables(),
    );
    addRoute(
      app,
      'recordReceivablePayment',
      { preHandler: admin('admin.billing') },
      async (request, reply) => {
        const receivable = await disputes.recordReceivablePayment(
          staff(request),
          (request.params as { organisationId: string }).organisationId,
          request.body as { amountKobo: number; reason: string },
        );
        reply.code(201);
        return receivable;
      },
    );
    return Promise.resolve();
  };
}
