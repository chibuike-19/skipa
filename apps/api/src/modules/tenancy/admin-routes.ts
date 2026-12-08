// Super admin store routes (PRD 11.1, 7.2, SA-04, SA-09, CS-06, PY-12, 12.1). GET routes are open to
// support agents (admin.read); changes need the super admin permission for that area.
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requirePermission, requireSession } from '../../platform/auth.ts';
import { AppError } from '../../platform/errors.ts';
import { addRoute } from '../../platform/route.ts';
import type { CatalogueService } from '../catalogue/service.ts';
import type { StaffService } from '../identity/staff-service.ts';
import type { StoreAdmin } from './admin.ts';

function context(request: FastifyRequest) {
  const actor = request.auth.user;
  if (!actor) throw new AppError('AUTH-001');
  return { actor, ip: request.ip };
}

const orgParam = (r: FastifyRequest) => (r.params as { organisationId: string }).organisationId;

export function storeAdminRoutes(deps: {
  admin: StoreAdmin;
  catalogue: CatalogueService;
  staff: StaffService;
}) {
  const { admin, catalogue, staff } = deps;
  return (app: FastifyInstance): Promise<void> => {
    const can = (permission: Parameters<typeof requirePermission>[0]) => [
      requireSession({ surfaces: ['admin'] }),
      requirePermission(permission),
    ];

    addRoute(app, 'listOrganisations', { preHandler: can('admin.read') }, (request) =>
      admin.list(request.query as { q?: string; status?: string; cursor?: string }),
    );
    addRoute(app, 'getOrganisation', { preHandler: can('admin.read') }, (request) =>
      admin.get(orgParam(request)),
    );
    addRoute(
      app,
      'createOrganisation',
      { preHandler: can('admin.stores') },
      async (request, reply) => {
        const created = await admin.create(
          context(request),
          request.body as Parameters<StoreAdmin['create']>[1],
        );
        reply.code(201);
        return created;
      },
    );
    addRoute(app, 'updateOrganisation', { preHandler: can('admin.stores') }, (request) =>
      admin.update(
        context(request),
        orgParam(request),
        request.body as Parameters<StoreAdmin['update']>[2],
      ),
    );
    addRoute(app, 'listAdminBranches', { preHandler: can('admin.read') }, (request) =>
      admin.branches(orgParam(request)),
    );
    addRoute(app, 'listBanks', { preHandler: can('admin.read') }, () => admin.banks());
    addRoute(app, 'getOnboarding', { preHandler: can('admin.read') }, (request) =>
      admin.onboarding(orgParam(request)),
    );
    addRoute(app, 'updateOnboardingStep', { preHandler: can('admin.stores') }, (request) =>
      admin.updateStep(
        context(request),
        orgParam(request),
        (request.params as { stepKey: string }).stepKey,
        request.body as Parameters<StoreAdmin['updateStep']>[3],
      ),
    );
    addRoute(app, 'changePlan', { preHandler: can('admin.billing') }, (request) =>
      admin.changePlan(
        context(request),
        orgParam(request),
        request.body as Parameters<StoreAdmin['changePlan']>[2],
      ),
    );
    addRoute(app, 'createSubaccount', { preHandler: can('admin.billing') }, (request) =>
      admin.createSubaccount(
        context(request),
        orgParam(request),
        request.body as { bankCode: string; accountNumber: string },
      ),
    );
    addRoute(app, 'createBranch', { preHandler: can('admin.stores') }, async (request, reply) => {
      const branch = await admin.createBranch(
        context(request),
        orgParam(request),
        request.body as Parameters<StoreAdmin['createBranch']>[2],
      );
      reply.code(201);
      return branch;
    });
    addRoute(app, 'configurePos', { preHandler: can('admin.stores') }, (request) =>
      admin.configurePos(
        context(request),
        orgParam(request),
        request.body as Parameters<StoreAdmin['configurePos']>[2],
      ),
    );

    addRoute(app, 'adminSwitchBranch', { preHandler: can('admin.platform_switch') }, (request) =>
      admin.switchBranch(
        context(request),
        (request.params as { branchId: string }).branchId,
        request.body as { enabled: boolean; reason: string; confirmation: string },
      ),
    );
    addRoute(
      app,
      'platformSwitch',
      { preHandler: can('admin.platform_switch') },
      async (request, reply) => {
        await admin.switchPlatform(
          context(request),
          request.body as { enabled: boolean; reason: string; confirmation: string },
        );
        return reply.code(200).send();
      },
    );

    addRoute(app, 'listFlags', { preHandler: can('admin.read') }, () => admin.flags());
    addRoute(app, 'updateFlag', { preHandler: can('admin.flags') }, (request) =>
      admin.updateFlag(
        context(request),
        (request.params as { flagKey: string }).flagKey,
        request.body as Parameters<StoreAdmin['updateFlag']>[2],
      ),
    );
    addRoute(app, 'getPlatformSettings', { preHandler: can('admin.read') }, () => admin.settings());
    addRoute(app, 'updatePlatformSettings', { preHandler: can('admin.config') }, (request) =>
      admin.updateSettings(
        context(request),
        request.body as Parameters<StoreAdmin['updateSettings']>[1],
      ),
    );

    addRoute(app, 'listStandardCategories', { preHandler: can('admin.read') }, () =>
      catalogue.standardCategories(),
    );
    addRoute(
      app,
      'createStandardCategory',
      { preHandler: can('admin.config') },
      async (request, reply) => {
        const created = await catalogue.createStandardCategory(
          request.body as Parameters<CatalogueService['createStandardCategory']>[0],
        );
        reply.code(201);
        return created;
      },
    );
    addRoute(app, 'updateStandardCategory', { preHandler: can('admin.config') }, (request) =>
      catalogue.updateStandardCategory(
        context(request),
        (request.params as { categoryId: string }).categoryId,
        request.body as Parameters<CatalogueService['updateStandardCategory']>[2],
      ),
    );
    addRoute(app, 'listUsers', { preHandler: can('admin.read') }, (request) =>
      staff.adminList(
        request.query as { q?: string; role?: string; scope?: string; cursor?: string },
      ),
    );
    addRoute(app, 'getUserSummary', { preHandler: can('admin.read') }, () => staff.adminSummary());
    addRoute(
      app,
      'inviteSkipaTeamMember',
      { preHandler: can('admin.users') },
      async (request, reply) => {
        const user = await staff.inviteSkipaTeam(
          { actor: context(request).actor, ip: request.ip },
          request.body as { name: string; email: string; role: 'super_admin' | 'support_agent' },
        );
        reply.code(201);
        return user;
      },
    );
    addRoute(app, 'endUserSessions', { preHandler: can('admin.users') }, async (request, reply) => {
      await staff.endAllSessions(
        { actor: context(request).actor, ip: request.ip },
        (request.params as { userId: string }).userId,
        (request.body as { reason: string }).reason,
      );
      return reply.code(204).send();
    });
    return Promise.resolve();
  };
}
