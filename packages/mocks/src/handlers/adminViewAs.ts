// Super admin · a store's branches and "view as store" (SA-03, SA-ViewAs), as apps/api
// tenancy/admin-routes.ts and identity/admin.ts answer them. startViewAs needs a reason of at least
// 10 characters and a branch of that store (or none for all branches); it is logged in the store's
// audit log and returns a read-only store-surface token for an hour. The store mocks accept that
// token (state.ts) as Adunni Mart's head office, read only.
import { adminBranches, getOrganisation } from '../admin.ts';
import { storeAudit } from '../audit.ts';
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { BRANCHES, ORG, STAFF } from '../seed.ts';
import { viewAsToken } from '../state.ts';
import { adminGate } from './admin.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};
const MISSING = '0193a1f2-0000-7000-8000-0000000000ff';
const LEKKI = BRANCHES[0]?.branch.branchId ?? MISSING;
const VIEW_AS_MS = 60 * 60 * 1000;

export const adminViewAsMocks: MockDefinition[] = [
  mock(
    'listAdminBranches',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const list = adminBranches(params.organisationId ?? '');
      return list === undefined ? apiError('SYS-404', 'no such store') : json(list as never);
    },
    [
      { ...ADMIN, params: { organisationId: ORG.adunni } },
      { ...ADMIN, params: { organisationId: MISSING } },
    ],
  ),

  mock(
    'startViewAs',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{
        organisationId?: unknown;
        branchId?: unknown;
        reason?: unknown;
      }>(request);
      const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
      if (reason.length < 10)
        return apiError(
          'SYS-400',
          'give a reason of at least 10 characters',
          {},
          { field: 'reason' },
        );
      const organisationId = typeof body?.organisationId === 'string' ? body.organisationId : '';
      const branchId = typeof body?.branchId === 'string' ? body.branchId : null;
      const branches = adminBranches(organisationId);
      if (
        getOrganisation(organisationId) === undefined ||
        branches === undefined ||
        (branchId !== null && !branches.some((b) => b.id === branchId))
      )
        return apiError('SYS-409', 'no such store or branch');
      const expiresAt = new Date(Date.now() + VIEW_AS_MS).toISOString();
      storeAudit.recordPlatform({
        organisationId,
        actorName: STAFF.admin.name,
        actorRole: 'super_admin',
        action: 'admin.view_as',
        targetType: 'organisation',
        targetId: organisationId,
        branchId: null,
        before: null,
        after: { branchId, expiresAt },
        reason,
      });
      return json({ token: viewAsToken(organisationId, branchId), expiresAt }, 201);
    },
    [
      {
        ...ADMIN,
        body: { organisationId: ORG.adunni, branchId: LEKKI, reason: 'Checking Ikeja sync alert' },
      },
      { ...ADMIN, body: { organisationId: ORG.adunni, reason: 'Helping head office set up' } },
      { ...ADMIN, body: { organisationId: MISSING, reason: 'Checking an alert for them' } },
    ],
  ),
];
