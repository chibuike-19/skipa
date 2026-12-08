// Store · Settings routes (CS-06, EX-11, PY-11, SD-03, SD-08, SH-01). Store managers and head
// office admins; what each may change is decided in the service from @skipa/domain.
import type { SettingValues } from '@skipa/domain/settings';
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireDevice, requireSession, requireStaff } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { TenancyService } from './service.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

const branchParam = (request: FastifyRequest) => (request.params as { branchId: string }).branchId;

export function tenancyRoutes(tenancy: TenancyService) {
  return (app: FastifyInstance): Promise<void> => {
    const guard = [requireSession({ surfaces: ['store'] }), requireStaff()];
    const idempotent = {
      idempotency: { subject: (r: FastifyRequest) => `user:${r.auth.user?.id ?? 'none'}` },
    };

    // ---- discovery (SH-26): any device ----------------------------------------------------------
    addRoute(app, 'searchStores', { preHandler: requireDevice() }, (request) => {
      const { q, limit } = request.query as { q?: string; limit?: number };
      return tenancy.searchStores(q, limit);
    });

    addRoute(app, 'getBranchPublic', { preHandler: requireDevice() }, (request) =>
      tenancy.discoverBranch(branchParam(request)),
    );

    addRoute(app, 'getBranchSettings', { preHandler: guard }, (request) =>
      tenancy.settings(context(request).actor, branchParam(request)),
    );

    addRoute(app, 'getPaymentChannelStats', { preHandler: guard }, (request) =>
      tenancy.paymentChannels(context(request).actor, branchParam(request)),
    );

    addRoute(app, 'updateBranchSettings', { preHandler: guard }, (request) => {
      const body = request.body as { settings: Partial<SettingValues>; reason: string };
      return tenancy.updateSettings(context(request), branchParam(request), body);
    });

    addRoute(app, 'switchOffBranch', { preHandler: guard, config: idempotent }, (request) => {
      const { reason } = request.body as { reason: string };
      return tenancy.switchBranch(context(request), branchParam(request), false, reason);
    });

    addRoute(app, 'switchOnBranch', { preHandler: guard, config: idempotent }, (request) => {
      const { reason } = request.body as { reason: string };
      return tenancy.switchBranch(context(request), branchParam(request), true, reason);
    });

    addRoute(app, 'listQrCodes', { preHandler: guard }, (request) =>
      tenancy.qrCodes(context(request).actor, branchParam(request)),
    );

    addRoute(app, 'createQrCode', { preHandler: guard }, async (request, reply) => {
      const { locationLabel } = request.body as { locationLabel: string };
      const qr = await tenancy.addQrCode(context(request), branchParam(request), locationLabel);
      reply.code(201);
      return qr;
    });

    addRoute(app, 'getQrSign', { preHandler: guard }, (request) =>
      tenancy.qrSignContent(
        context(request).actor,
        (request.params as { qrCodeId: string }).qrCodeId,
      ),
    );

    addRoute(app, 'qrSignPdf', { preHandler: guard }, async (request, reply) => {
      const { qrCodeId } = request.params as { qrCodeId: string };
      const { pdf, filename } = await tenancy.qrSign(context(request).actor, qrCodeId);
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('Cache-Control', 'private, no-store')
        .send(pdf);
    });
    return Promise.resolve();
  };
}
