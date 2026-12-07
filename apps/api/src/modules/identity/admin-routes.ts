// Super admin routes for people (RB-05, SA-03, 11.1): the personal-data reason gate, shoppers and
// "view as store". Unmasked fields need X-Skipa-Access-Grant from POST /v1/admin/personal-data-access.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { PeopleAdmin } from './admin.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

function grantOf(request: FastifyRequest) {
  const value = request.headers['x-skipa-access-grant'];
  return typeof value === 'string' ? value : undefined;
}

const shopperParam = (r: FastifyRequest) => (r.params as { shopperId: string }).shopperId;

export function peopleAdminRoutes(people: PeopleAdmin) {
  return (app: FastifyInstance): Promise<void> => {
    const can = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(permission),
    ];

    addRoute(
      app,
      'requestPersonalDataAccess',
      { preHandler: can('admin.view_as') },
      async (request, reply) => {
        const grant = await people.requestAccess(
          context(request),
          request.body as Parameters<PeopleAdmin['requestAccess']>[1],
        );
        reply.code(201);
        return grant;
      },
    );
    addRoute(app, 'searchShoppers', { preHandler: can('admin.read') }, (request) =>
      people.search(
        context(request).actor,
        grantOf(request),
        request.query as { phone?: string; receiptNumber?: string; cursor?: string },
      ),
    );
    addRoute(app, 'getShopper', { preHandler: can('admin.read') }, (request) =>
      people.get(context(request).actor, grantOf(request), shopperParam(request)),
    );
    addRoute(app, 'listShopperOrders', { preHandler: can('admin.read') }, (request) =>
      people.orders(
        context(request).actor,
        grantOf(request),
        shopperParam(request),
        (request.query as { cursor?: string }).cursor,
      ),
    );
    addRoute(app, 'suspendShopper', { preHandler: can('admin.users') }, async (request, reply) => {
      await people.suspend(
        context(request),
        shopperParam(request),
        (request.body as { reason: string }).reason,
      );
      return reply.code(204).send();
    });
    addRoute(app, 'startViewAs', { preHandler: can('admin.view_as') }, async (request, reply) => {
      const grant = await people.viewAs(
        context(request),
        request.body as Parameters<PeopleAdmin['viewAs']>[1],
      );
      reply.code(201);
      return grant;
    });
    return Promise.resolve();
  };
}
