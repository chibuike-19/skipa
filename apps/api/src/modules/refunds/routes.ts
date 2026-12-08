// Refund routes (AD-07): shoppers request and follow a refund; the store decides and records the
// payment it made outside Skipa (PY-07, PY-08, PY-10).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { RefundMethod, RefundReason } from '@skipa/domain/refunds';

import {
  requireDevice,
  requirePermission,
  requireSession,
  type StaffIdentity,
} from '../../platform/auth.ts';
import { addRoute } from '../../platform/route.ts';
import type { RefundsService } from './service.ts';

const shopper = (request: FastifyRequest) => ({
  deviceId: request.auth.deviceId,
  shopperId: request.auth.shopperId,
  appVersion: request.auth.client?.version,
});
const staff = (request: FastifyRequest) => request.auth.user as StaffIdentity;
const refundParam = (request: FastifyRequest) => (request.params as { refundId: string }).refundId;

export function refundRoutes(refunds: RefundsService) {
  return (app: FastifyInstance): Promise<void> => {
    const device = requireDevice();
    const byDevice = {
      idempotency: {
        subject: (r: FastifyRequest) =>
          r.auth.deviceId !== undefined
            ? `device:${r.auth.deviceId}`
            : `shopper:${r.auth.shopperId ?? 'none'}`,
      },
    };
    const byUser = {
      idempotency: { subject: (r: FastifyRequest) => `user:${r.auth.user?.id ?? 'none'}` },
    };
    const store = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['store'] }),
      requirePermission(permission),
    ];

    addRoute(
      app,
      'requestRefund',
      { preHandler: device, config: byDevice },
      async (request, reply) => {
        const { receiptId } = request.params as { receiptId: string };
        const body = request.body as {
          reason: RefundReason;
          note?: string;
          contactEmail?: string;
        };
        const refund = await refunds.request(shopper(request), receiptId, body);
        reply.code(201);
        return refund;
      },
    );

    addRoute(app, 'getMyRefund', { preHandler: device }, (request) =>
      refunds.getMine(shopper(request), refundParam(request)),
    );

    addRoute(
      app,
      'listAdminRefunds',
      {
        preHandler: [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')],
      },
      (request) =>
        refunds.adminList(
          request.query as {
            status?: string;
            liability?: string;
            organisationId?: string;
            cursor?: string;
          },
        ),
    );
    addRoute(app, 'listRefunds', { preHandler: store('receipts.read') }, (request) =>
      refunds.list(
        staff(request),
        request.query as { status?: string; branchId?: string; cursor?: string },
      ),
    );

    addRoute(
      app,
      'createStoreRefund',
      { preHandler: store('refunds.approve'), config: byUser },
      async (request, reply) => {
        const refund = await refunds.createForStore(
          staff(request),
          request.body as { orderId: string; reason: RefundReason; note?: string },
        );
        reply.code(201);
        return refund;
      },
    );

    addRoute(
      app,
      'approveRefund',
      { preHandler: store('refunds.approve'), config: byUser },
      (request) =>
        refunds.approve(
          staff(request),
          refundParam(request),
          (request.body as { note?: string } | undefined)?.note,
        ),
    );

    addRoute(
      app,
      'declineRefund',
      { preHandler: store('refunds.decline'), config: byUser },
      (request) =>
        refunds.decline(
          staff(request),
          refundParam(request),
          (request.body as { reason: string }).reason,
        ),
    );

    addRoute(
      app,
      'recordRefundPayment',
      { preHandler: store('refunds.record_payment'), config: byUser },
      (request) =>
        refunds.recordPayment(
          staff(request),
          refundParam(request),
          request.body as {
            method: RefundMethod;
            paidAt: string;
            reference?: string;
            note?: string;
          },
        ),
    );
    return Promise.resolve();
  };
}
