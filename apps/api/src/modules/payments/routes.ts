// Order and payment routes (PY-01, SH-17–19). Creating an order and starting a payment need an
// Idempotency-Key; the database also refuses a second order or attempt for the same key.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireDevice } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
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

export function paymentsRoutes(payments: PaymentsService, shopperAppUrl: string) {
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

    // PY-03: "never trusted as success on its own"; one check per order every 5 seconds.
    addRoute(
      app,
      'nudgeVerify',
      {
        preHandler: guard,
        config: {
          rateLimit: {
            max: 1,
            timeWindow: 5_000,
            keyGenerator: (r: FastifyRequest) => `verify:${orderParam(r)}`,
          },
        },
      },
      async (request, reply) => {
        const order = await payments.nudgeVerify(caller(request), orderParam(request));
        reply.code(202);
        return order;
      },
    );

    // Q09: Paystack's redirect checkout comes back here, then on to the confirming screen.
    addRoute(
      app,
      'paymentReturn',
      {
        config: {
          rateLimit: { max: 60, timeWindow: 60_000, keyGenerator: (r: FastifyRequest) => r.ip },
        },
      },
      async (request, reply) => {
        const { reference, trxref } = request.query as { reference?: string; trxref?: string };
        const ref = reference ?? trxref;
        if (ref === undefined || ref.length === 0 || ref.length > 100)
          throw new AppError('SYS-400', {
            message: 'reference is required',
            details: { field: 'reference' },
          });
        const orderId = await payments.paymentReturn(ref);
        const base = shopperAppUrl.replace(/\/$/, '');
        return reply.redirect(
          orderId === undefined ? `${base}/` : `${base}/orders/${orderId}/confirming`,
          302,
        );
      },
    );
    return Promise.resolve();
  };
}

/** POST /v1/webhooks/paystack, in its own scope: the signature is over the raw bytes. */
export function paystackWebhookRoutes(payments: PaymentsService) {
  return (app: FastifyInstance): Promise<void> => {
    app.removeAllContentTypeParsers();
    app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: 262_144 }, (_req, body, done) => {
      done(null, body);
    });
    addRoute(
      app,
      'paystackWebhook',
      {
        config: {
          rateLimit: { max: 1_200, timeWindow: 60_000, keyGenerator: (r: FastifyRequest) => r.ip },
        },
      },
      async (request, reply) => {
        const signature = request.headers['x-paystack-signature'];
        await payments.receiveWebhook(
          Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0),
          typeof signature === 'string' ? signature : undefined,
        );
        return reply.code(200).send();
      },
    );
    return Promise.resolve();
  };
}
