// Receipt routes for shoppers (SH-18–24): read with the exit QR, list, email, rate.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireDevice } from '../../platform/auth.ts';
import { addRoute } from '../../platform/route.ts';
import type { ReceiptsService } from './service.ts';

const caller = (request: FastifyRequest) => ({
  deviceId: request.auth.deviceId,
  shopperId: request.auth.shopperId,
});
const receiptParam = (request: FastifyRequest) =>
  (request.params as { receiptId: string }).receiptId;

export function receiptRoutes(receipts: ReceiptsService) {
  return (app: FastifyInstance): Promise<void> => {
    const guard = requireDevice();

    addRoute(app, 'getReceipt', { preHandler: guard }, (request) =>
      receipts.getReceipt(caller(request), receiptParam(request)),
    );

    addRoute(app, 'listMyReceipts', { preHandler: guard }, (request) =>
      receipts.listMine(
        caller(request),
        request.query as { organisationId?: string; cursor?: string; limit?: number },
      ),
    );

    addRoute(
      app,
      'emailReceipt',
      {
        preHandler: guard,
        config: {
          idempotency: {
            subject: (r: FastifyRequest) =>
              r.auth.deviceId !== undefined
                ? `device:${r.auth.deviceId}`
                : `shopper:${r.auth.shopperId ?? 'none'}`,
          },
          // Email is the scarce channel (AD-14): a few sends per receipt per hour.
          rateLimit: {
            max: 3,
            timeWindow: 3_600_000,
            keyGenerator: (r: FastifyRequest) => `receipt-email:${receiptParam(r)}`,
          },
        },
      },
      async (request, reply) => {
        const { email } = request.body as { email?: string };
        await receipts.emailReceipt(caller(request), receiptParam(request), email);
        return reply.code(202).send();
      },
    );

    addRoute(app, 'rateVisit', { preHandler: guard }, async (request, reply) => {
      await receipts.rate(
        caller(request),
        receiptParam(request),
        request.body as { score: number; comment?: string },
      );
      return reply.code(204).send();
    });
    return Promise.resolve();
  };
}
