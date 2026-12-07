// Export routes (SD-05, SA-07): ask for an export, follow it, download it.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { ExportsService } from './service.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

type Input = Parameters<ExportsService['storeCreate']>[1];
const idParam = (r: FastifyRequest) => (r.params as { exportId: string }).exportId;
const subject = (r: FastifyRequest) => `user:${r.auth.user?.id ?? 'none'}`;

export function exportRoutes(exports: ExportsService) {
  return (app: FastifyInstance): Promise<void> => {
    const store = [
      requireSession({ surfaces: ['store'] }),
      requireStaff(),
      requirePermission('exports.create'),
    ];
    const admin = (p: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(p),
    ];

    addRoute(
      app,
      'createExport',
      { preHandler: store, config: { idempotency: { subject } } },
      async (request, reply) => {
        const created = await exports.storeCreate(context(request), request.body as Input);
        reply.code(202);
        return created;
      },
    );
    addRoute(app, 'listStoreExports', { preHandler: store }, (request) =>
      exports.storeList(context(request).actor, (request.query as { cursor?: string }).cursor),
    );
    addRoute(app, 'getExport', { preHandler: store }, (request) =>
      exports.storeGet(context(request).actor, idParam(request)),
    );
    addRoute(
      app,
      'createAdminExport',
      { preHandler: admin('admin.read'), config: { idempotency: { subject } } },
      async (request, reply) => {
        const created = await exports.adminCreate(context(request), request.body as Input);
        reply.code(202);
        return created;
      },
    );
    addRoute(app, 'getAdminExport', { preHandler: admin('admin.read') }, (request) =>
      exports.adminGet(idParam(request)),
    );
    addRoute(
      app,
      'downloadExport',
      { preHandler: [requireSession({ surfaces: ['store', 'admin'] }), requireStaff()] },
      async (request, reply) => {
        const surface = request.auth.session?.surface ?? 'store';
        const file = await exports.download(context(request).actor, surface, idParam(request));
        return reply
          .type('text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="${file.filename}"`)
          .header('cache-control', 'private, no-store')
          .send(file.body);
      },
    );
    return Promise.resolve();
  };
}
