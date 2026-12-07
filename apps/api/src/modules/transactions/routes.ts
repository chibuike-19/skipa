// Transaction routes: receipt lists (SD-05, 11.1), traces (SD-02, 11.3, SA-06), a store's shoppers
// (ST-09) and the stores a shopper visited (SH-30).
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { TransactionsService } from './service.ts';

function actorOf(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return actor;
}

type ListQuery = Parameters<TransactionsService['adminList']>[0];

export function transactionRoutes(transactions: TransactionsService) {
  return (app: FastifyInstance): Promise<void> => {
    const admin = [requireSession({ surfaces: ['admin'] }), requirePermission('admin.read')];
    const store = [
      requireSession({ surfaces: ['store'] }),
      requireStaff(),
      requirePermission('receipts.read'),
    ];

    addRoute(app, 'listTransactions', { preHandler: admin }, (request) =>
      transactions.adminList(request.query as ListQuery),
    );
    addRoute(app, 'getOrderTrace', { preHandler: admin }, (request) =>
      transactions.adminTrace((request.params as { orderId: string }).orderId),
    );
    addRoute(app, 'listReceipts', { preHandler: store }, (request) =>
      transactions.storeList(actorOf(request), request.query as ListQuery),
    );
    addRoute(app, 'getReceiptTrace', { preHandler: store }, (request) =>
      transactions.storeTrace(
        actorOf(request),
        (request.params as { receiptId: string }).receiptId,
      ),
    );
    addRoute(
      app,
      'listStoreShoppers',
      {
        preHandler: [
          requireSession({ surfaces: ['store'] }),
          requireStaff(),
          requirePermission('live.read'),
        ],
      },
      (request) =>
        transactions.storeShoppers(
          actorOf(request),
          request.query as { cursor?: string; starRange?: string; branchId?: string },
        ),
    );
    addRoute(
      app,
      'listVisitedStores',
      { preHandler: requireSession({ surfaces: ['shopper'] }) },
      (request) => {
        const shopperId = request.auth.shopperId;
        if (shopperId === undefined) throw new AppError('AUTH-001', { message: 'sign in first' });
        return transactions.visitedStores(shopperId);
      },
    );
    return Promise.resolve();
  };
}
