// Super admin · Branding and Loyalty (SA-Branding: BR-09; SA-Loyalty: ST-02, ST-10), as apps/api
// branding/routes.ts and stars/routes.ts answer them. Everyone signed in to the admin reads; the API
// keeps resets to `admin.stores` and new star rules to `admin.config` (the mocks have one super
// admin). Both are in the platform audit log.
import { getOrganisation } from '../admin.ts';
import { storeAudit } from '../audit.ts';
import { adminBranding, isBrandingFailure } from '../branding.ts';
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { loyalty } from '../loyalty.ts';
import { ORG, STAFF } from '../seed.ts';
import { adminGate } from './admin.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};
const TOLU = { name: STAFF.admin.name, role: 'super_admin' };
const EKO = '0193a1f2-0000-7000-8000-00000000000d';
const MISSING = '0193a1f2-0000-7000-8000-0000000000ff';

const nameOf = (organisationId: string) => getOrganisation(organisationId)?.name;

export const adminBrandMocks: MockDefinition[] = [
  mock(
    'listAllBranding',
    ({ request }) => adminGate(request) ?? json(adminBranding.listAll(nameOf) as never),
    [ADMIN],
  ),

  mock(
    'resetBranding',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ reason?: unknown }>(request);
      const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
      if (reason.length < 3 || reason.length > 300)
        return apiError(
          'SYS-400',
          'give a reason (at least 3 characters)',
          {},
          { field: 'reason' },
        );
      const id = params.organisationId ?? '';
      const name = nameOf(id);
      if (name === undefined) return apiError('SYS-404', 'no such store');
      const out = adminBranding.reset(id, name, reason, TOLU);
      if (isBrandingFailure(out))
        return apiError('SYS-409', 'message' in out ? out.message : 'conflict');
      return json(out as never);
    },
    [
      { ...ADMIN, params: { organisationId: ORG.harbour }, body: { reason: 'Wrong logo' } },
      // Nothing published: already the default look.
      { ...ADMIN, params: { organisationId: EKO }, body: { reason: 'Head office asked' } },
      { ...ADMIN, params: { organisationId: MISSING }, body: { reason: 'Head office asked' } },
    ],
  ),

  mock('getLoyalty', ({ request }) => adminGate(request) ?? json(loyalty.rules() as never), [
    ADMIN,
  ]),

  mock(
    'saveLoyalty',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<Record<string, unknown>>(request);
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const out = loyalty.save({
        version: body.version,
        perVisit: body.perVisit,
        dailyCapPerStore: body.dailyCapPerStore,
        bonuses: body.bonuses,
        tiersEnabled: body.tiersEnabled,
        effectiveFrom: body.effectiveFrom,
      });
      if ('code' in out)
        return out.code === 'SYS-400'
          ? apiError('SYS-400', out.message, {}, { field: out.field })
          : apiError('SYS-409', out.message, {}, { expectedVersion: out.expectedVersion });
      const { saved, before } = out;
      const rules = (v: { perVisit: number; dailyCapPerStore: number }) => ({
        perVisit: v.perVisit,
        dailyCapPerStore: v.dailyCapPerStore,
        bonuses: [],
        tiersEnabled: false,
      });
      // As stars/service.ts: the before and after versions, no reason.
      storeAudit.recordPlatform({
        organisationId: null,
        actorName: TOLU.name,
        actorRole: TOLU.role,
        action: 'loyalty.rules',
        targetType: 'loyalty_rules',
        targetId: null,
        branchId: null,
        before: before === undefined ? null : { version: before.version, rules: rules(before) },
        after: { version: saved.version, rules: rules(saved), effectiveFrom: saved.effectiveFrom },
        reason: null,
      });
      return json({ ...rules(saved), version: saved.version, effectiveFrom: saved.effectiveFrom });
    },
    [
      { ...ADMIN, body: { version: 4, perVisit: 2, dailyCapPerStore: 1, tiersEnabled: false } },
      { ...ADMIN, body: { version: 3, perVisit: 1, dailyCapPerStore: 1, tiersEnabled: false } },
      { ...ADMIN, body: { version: 4, perVisit: 0, dailyCapPerStore: 1, tiersEnabled: false } },
      { ...ADMIN, body: { version: 4, perVisit: 1, dailyCapPerStore: 1, tiersEnabled: true } },
    ],
  ),
];
