// Order and payment routes (PY-01, SH-17–19). Creating an order and starting a payment need an
// Idempotency-Key; the database also refuses a second order or attempt for the same key.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireDevice } from '../../platform/auth.ts';
import { addRoute } from '../../platform/route.ts';
import type { Channel } from './repo.ts';
import type { OrderInput, PaymentsService } from './service.ts';

function caller(request: FastifyRequest) {
  return {
    deviceId: request.auth.deviceId,
    shopperId: request.auth.shopperId,
    appVersion: request.auth.client?.version,
  };
}

const subject = (request: FastifyRequest) =>
  request.auth.deviceId !== undefined
    ? `device:${request.auth.deviceId}`
    : `shopper:${request.auth.shopperId ?? 'none'}`;

const orderParam = (request: FastifyRequest) => (request.params as { orderId: string }).orderId;
/** The idempotency plugin has already checked the header is a UUID. */
const keyOf = (request: FastifyRequest) => request.headers['idempotency-key'] as string;

export function paymentsRoutes(payments: PaymentsService) {
  return (app: FastifyInstance): Promise<void> => {
    const guard = requireDevice();
    const idempotent = { idempotency: { subject } };

    addRoute(
      app,
      'createOrder',
      { preHandler: guard, config: idempotent },
      async (request, reply) => {
        const order = await payments.createOrder(
          caller(request),
          keyOf(request),
          request.body as OrderInput,
        );
        reply.code(201);
        return order;
      },
    );

    addRoute(app, 'getOrder', { preHandler: guard }, (request) =>
      payments.getOrder(caller(request), orderParam(request)),
    );

    addRoute(
      app,
      'startPayment',
      { preHandler: guard, config: idempotent },
      async (request, reply) => {
        const { channel } = request.body as { channel: Channel };
        const attempt = await payments.startPayment(
          caller(request),
          orderParam(request),
          keyOf(request),
          channel,
        );
        reply.code(201);
        return attempt;
      },
    );
    return Promise.resolve();
  };
}
