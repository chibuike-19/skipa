// Store · Staff routes (RB-01, RB-03, RB-04, NF-28). Store managers and head office admins only.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { StaffService, StoreRole } from './staff-service.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

export function staffRoutes(staff: StaffService) {
  return (app: FastifyInstance): Promise<void> => {
    const guard = [requireSession({ surfaces: ['store'] }), requirePermission('staff.invite')];

    addRoute(app, 'listStaff', { preHandler: guard }, (request) =>
      staff.list(context(request).actor),
    );

    addRoute(
      app,
      'inviteStaff',
      {
        preHandler: guard,
        config: {
          idempotency: { subject: (r: FastifyRequest) => `user:${r.auth.user?.id ?? 'none'}` },
        },
      },
      async (request, reply) => {
        const body = request.body as {
          name: string;
          email: string;
          role: StoreRole;
          branchIds: string[];
        };
        const member = await staff.invite(context(request), body);
        reply.code(201);
        return member;
      },
    );

    addRoute(app, 'resendInvite', { preHandler: guard }, async (request, reply) => {
      const { userId } = request.params as { userId: string };
      await staff.resendInvite(context(request), userId);
      return reply.code(204).send();
    });

    addRoute(app, 'cancelInvite', { preHandler: guard }, async (request, reply) => {
      const { userId } = request.params as { userId: string };
      await staff.cancelInvite(context(request), userId);
      return reply.code(204).send();
    });

    addRoute(app, 'updateStaff', { preHandler: guard }, (request) => {
      const { userId } = request.params as { userId: string };
      const body = request.body as Parameters<StaffService['update']>[2];
      return staff.update(context(request), userId, body);
    });

    addRoute(app, 'removeStaff', { preHandler: guard }, async (request, reply) => {
      const { userId } = request.params as { userId: string };
      await staff.remove(context(request), userId);
      return reply.code(204).send();
    });
    return Promise.resolve();
  };
}
