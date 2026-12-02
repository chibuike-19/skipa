// Privacy routes (NF-16): a shopper asks for their data or its deletion and downloads the export;
// head office sees the requests from shoppers who had visited the store.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { PrivacyService } from './service.ts';

function shopperOf(request: FastifyRequest) {
  const shopperId = request.auth.shopperId;
  if (shopperId === undefined) throw new AppError('AUTH-001');
  return shopperId;
}

export function privacyRoutes(privacy: PrivacyService) {
  return (app: FastifyInstance): Promise<void> => {
    const shopperOnly = requireSession({ surfaces: ['shopper'] });

    addRoute(app, 'createDataRequest', { preHandler: shopperOnly }, async (request, reply) => {
      const { type } = request.query as { type?: string };
      const created = await privacy.create(shopperOf(request), type);
      reply.code(201);
      return created;
    });
    addRoute(app, 'listDataRequests', { preHandler: shopperOnly }, (request) =>
      privacy.listMine(shopperOf(request)),
    );
    addRoute(app, 'downloadDataRequest', { preHandler: shopperOnly }, async (request, reply) => {
      const { requestId } = request.params as { requestId: string };
      const file = await privacy.download(shopperOf(request), requestId);
      return reply
        .type('application/json; charset=utf-8')
        .header('content-disposition', `attachment; filename="${file.filename}"`)
        .header('cache-control', 'private, no-store')
        .send(file.body);
    });
    addRoute(
      app,
      'listStoreDataRequests',
      {
        preHandler: [
          requireSession({ surfaces: ['store'] }),
          requireStaff(),
          requirePermission('data_requests.read'),
        ],
      },
      (request) => {
        const organisationId = request.auth.user?.organisationId;
        if (!organisationId) throw new AppError('AUTH-005');
        return privacy.listForStore(organisationId);
      },
    );
    return Promise.resolve();
  };
}
