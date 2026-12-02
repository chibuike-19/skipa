// Audit routes: the super admin's log (SA-07), a store's own log and its view of Skipa staff access
// (RB-05, RB-07, SD-20).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { AuditService } from './service.ts';

function actorOf(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return actor;
}

type Query = {
  organisationId?: string;
  action?: string;
  from?: string;
  to?: string;
  cursor?: string;
};

export function auditRoutes(audit: AuditService) {
  return (app: FastifyInstance): Promise<void> => {
    const store = [
      requireSession({ surfaces: ['store'] }),
      requireStaff(),
      requirePermission('audit.read'),
    ];
    addRoute(
      app,
      'getAuditLog',
      { preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')] },
      (request) => audit.platformLog(request.query as Query),
    );
    addRoute(app, 'getStoreAuditLog', { preHandler: store }, (request) =>
      audit.storeLog(actorOf(request), request.query as Query),
    );
    addRoute(app, 'getAdminAccessLog', { preHandler: store }, (request) =>
      audit.adminAccess(actorOf(request), (request.query as { cursor?: string }).cursor),
    );
    return Promise.resolve();
  };
}
