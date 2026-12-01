// Stars routes: the shopper's stars (ST-04, ST-08) and the super admin's star rules (ST-02).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, type StaffIdentity } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { StarsService } from './service.ts';

export function starsRoutes(stars: StarsService) {
  return (app: FastifyInstance): Promise<void> => {
    const admin = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(permission),
    ];

    addRoute(
      app,
      'getStars',
      { preHandler: requireSession({ surfaces: ['shopper'] }) },
      (request: FastifyRequest) => {
        const shopperId = request.auth.shopperId;
        if (shopperId === undefined)
          throw new AppError('AUTH-001', { message: 'registered shoppers only' });
        return stars.summary(shopperId);
      },
    );

    addRoute(app, 'getLoyalty', { preHandler: admin('admin.read') }, () => stars.rules());

    addRoute(app, 'saveLoyalty', { preHandler: admin('admin.config') }, (request) =>
      stars.saveRules(
        request.auth.user as StaffIdentity,
        request.body as Parameters<StarsService['saveRules']>[1],
      ),
    );
    return Promise.resolve();
  };
}
