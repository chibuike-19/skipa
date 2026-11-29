// Shopping routes: check-in, cart quote, unknown barcodes, end (SH-01–03, SH-12–16).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireDevice } from '../../platform/auth.ts';
import { addRoute } from '../../platform/route.ts';
import type { CartInput, ShoppingService, UnknownBarcodeInput } from './service.ts';

function caller(request: FastifyRequest) {
  return {
    deviceId: request.auth.deviceId,
    shopperId: request.auth.shopperId,
    appVersion: request.auth.client?.version,
  };
}

const sessionParam = (request: FastifyRequest) =>
  (request.params as { sessionId: string }).sessionId;

export function shoppingRoutes(shopping: ShoppingService) {
  return (app: FastifyInstance): Promise<void> => {
    const guard = requireDevice();

    addRoute(app, 'checkIn', { preHandler: guard }, async (request, reply) => {
      const body = request.body as Parameters<ShoppingService['checkIn']>[1];
      const session = await shopping.checkIn(caller(request), body);
      reply.code(201);
      return session;
    });

    addRoute(app, 'syncCart', { preHandler: guard }, (request) =>
      shopping.syncCart(caller(request), sessionParam(request), request.body as CartInput),
    );

    addRoute(app, 'reportUnknownBarcodes', { preHandler: guard }, async (request, reply) => {
      const { items } = request.body as { items: UnknownBarcodeInput[] };
      await shopping.reportUnknownBarcodes(caller(request), sessionParam(request), items);
      return reply.code(202).send();
    });

    addRoute(app, 'endSession', { preHandler: guard }, async (request, reply) => {
      await shopping.endSession(caller(request), sessionParam(request));
      return reply.code(204).send();
    });
    return Promise.resolve();
  };
}
