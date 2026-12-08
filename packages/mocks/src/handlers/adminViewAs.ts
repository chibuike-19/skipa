// Super admin · a store's branches and "view as store" (SA-03, SA-ViewAs), as apps/api
// tenancy/admin-routes.ts and identity/admin.ts answer them. startViewAs needs a reason of at least
// 10 characters and a branch of that store (or none for all branches); it is logged in the store's
// audit log and returns a read-only store-surface token for an hour. The store mocks accept that
// token (state.ts) as Adunni Mart's head office, read only.
import {
  adminBranches,
  getOrganisation,
  listOrganisations,
  SWITCH_OFF_CONFIRMATION,
} from '../admin.ts';
import { shopperBrand } from '../branding.ts';
import { storeAudit } from '../audit.ts';
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { BRANCHES, fixtures, ORG, STAFF } from '../seed.ts';
import {
  adminBranchesNow,
  branchSwitch,
  branchSwitchedOff,
  publish,
  viewAsToken,
} from '../state.ts';
import { adminGate } from './admin.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};
const MISSING = '0193a1f2-0000-7000-8000-0000000000ff';
const LEKKI = BRANCHES[0]?.branch.branchId ?? MISSING;
const VIEW_AS_MS = 60 * 60 * 1000;

/** A branch of any store, with its store (adminSwitchBranch looks across stores). */
function anyBranch(branchId: string) {
  for (const o of listOrganisations('', null)) {
    const b = adminBranchesNow(o.id)?.find((x) => x.id === branchId);
    if (b !== undefined) return { branch: b, store: o };
  }
  return undefined;
}

export const adminViewAsMocks: MockDefinition[] = [
  mock(
    'adminSwitchBranch',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ enabled?: unknown; reason?: unknown; confirmation?: unknown }>(
        request,
      );
      if (
        typeof body?.enabled !== 'boolean' ||
        typeof body.reason !== 'string' ||
        typeof body.confirmation !== 'string'
      )
        return apiError('SYS-400', 'enabled, reason and confirmation are required');
      const reason = body.reason.trim();
      if (reason.length < 10)
        return apiError(
          'SYS-400',
          'give a reason (at least 10 characters)',
          {},
          { field: 'reason' },
        );
      if (!body.enabled && body.confirmation.trim() !== SWITCH_OFF_CONFIRMATION)
        return apiError(
          'SYS-400',
          `type ${SWITCH_OFF_CONFIRMATION} to switch off`,
          {},
          { field: 'confirmation' },
        );
      const branchId = params.branchId ?? '';
      const found = anyBranch(branchId);
      if (found === undefined) return apiError('SYS-404', 'no such branch');
      if (branchSwitchedOff(branchId) === !body.enabled)
        return apiError(
          'SYS-409',
          `Skipa is already ${body.enabled ? 'on' : 'off'} at this branch`,
        );
      if (body.enabled) branchSwitch.on(branchId);
      else branchSwitch.off(branchId, STAFF.admin.name, reason);
      publish('platform', 'branch.status', { branchId });
      const seed = BRANCHES.find((b) => b.branch.branchId === branchId);
      const skipaStatus = body.enabled ? ('on' as const) : ('off' as const);
      return json(
        (seed === undefined
          ? {
              branchId,
              branchName: found.branch.name,
              area: found.branch.area,
              organisationId: found.store.id,
              storeName: found.store.name,
              brand: fixtures.checkIn.branch.brand,
              skipaStatus,
            }
          : { ...seed.branch, brand: shopperBrand(seed), skipaStatus }) as never,
      );
    },
    [
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000a5b01' },
        params: { branchId: BRANCHES[1]?.branch.branchId ?? MISSING },
        body: {
          enabled: false,
          reason: 'POS posting failing at this branch',
          confirmation: SWITCH_OFF_CONFIRMATION,
        },
      },
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000a5b02' },
        params: { branchId: LEKKI },
        body: { enabled: true, reason: 'Already on, nothing changes', confirmation: '' },
      },
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000a5b03' },
        params: { branchId: MISSING },
        body: {
          enabled: false,
          reason: 'No such branch here',
          confirmation: SWITCH_OFF_CONFIRMATION,
        },
      },
    ],
  ),

  mock(
    'listAdminBranches',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const list = adminBranchesNow(params.organisationId ?? '');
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
