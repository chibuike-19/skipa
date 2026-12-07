// Alert centre (PRD 9, 14.4), staff notification preferences (NT-04) and templates (NT-03).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { NotificationsService } from './service.ts';

function actorOf(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return actor;
}

const alertParam = (request: FastifyRequest) => (request.params as { alertId: string }).alertId;
type ListQuery = { status?: string; cursor?: string; branchId?: string };

export function notificationRoutes(notifications: NotificationsService) {
  return (app: FastifyInstance): Promise<void> => {
    const store = [
      requireSession({ surfaces: ['store'] }),
      requireStaff(),
      requirePermission('live.read'),
    ];
    const admin = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(permission),
    ];
    const anyStaff = [requireSession({ surfaces: ['store', 'exit', 'admin'] }), requireStaff()];

    addRoute(app, 'listStoreAlerts', { preHandler: store }, (request) =>
      notifications.storeAlerts(actorOf(request), request.query as ListQuery),
    );
    addRoute(app, 'ackStoreAlert', { preHandler: store }, async (request, reply) => {
      await notifications.acknowledgeStoreAlert(actorOf(request), alertParam(request));
      return reply.code(204).send();
    });

    addRoute(app, 'listPlatformAlerts', { preHandler: admin('admin.read') }, (request) =>
      notifications.platformAlerts(request.query as ListQuery),
    );
    addRoute(
      app,
      'ackPlatformAlert',
      { preHandler: admin('admin.config') },
      async (request, reply) => {
        await notifications.acknowledgePlatformAlert(actorOf(request), alertParam(request));
        return reply.code(204).send();
      },
    );

    addRoute(app, 'getNotificationPrefs', { preHandler: anyStaff }, (request) =>
      notifications.preferencesOf(actorOf(request)),
    );
    addRoute(app, 'setNotificationPrefs', { preHandler: anyStaff }, (request) =>
      notifications.savePreferencesOf(
        actorOf(request),
        request.body as { alertKey: string; inApp: boolean; email: boolean }[],
      ),
    );

    addRoute(app, 'listTemplates', { preHandler: admin('admin.read') }, () =>
      notifications.templates(),
    );
    addRoute(app, 'saveTemplate', { preHandler: admin('admin.config') }, (request) => {
      const { templateKey, channel } = request.params as { templateKey: string; channel: string };
      return notifications.saveTemplate(
        actorOf(request),
        templateKey,
        channel,
        request.body as { subject?: string; body: string; activate?: boolean },
      );
    });
    return Promise.resolve();
  };
}
