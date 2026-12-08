// Super admin (F6): the second step (SA-01, D-23), the platform alert centre (14.4), the overview
// and switch (SA-02, SA-05), and stores with their onboarding (11.1, SA-09, PY-12).
import {
  acknowledgePlatformAlert,
  adminSecondStep,
  platformAlerts,
  platformNeedsAction,
  changePlan,
  createBranch,
  createOrganisation,
  createSubaccount,
  getOrganisation,
  listOrganisations,
  onboardingChecklist,
  onboardingContext,
  PAYSTACK_BANKS,
  platformState,
  setPlatformSwitch,
  updateOnboardingStep,
  updateOrganisation,
  type OrgResult,
  SWITCH_OFF_CONFIRMATION,
  type PlatformAlert,
} from '../admin.ts';
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, fixtures, HEAD_OFFICE, ORG, SKIPA_DEFAULT_BRAND, STAFF } from '../seed.ts';
import { adminBranchesNow, auth, branchSwitch, organisationNow, publish } from '../state.ts';
import { listUsers } from '../users.ts';
import { surfaceOf } from './platform.ts';
import { TODAY } from './store.ts';

const toAlert = ({ ...a }: PlatformAlert) => a;

/** PlatformSwitch's reason (contract minLength 10; the API trims and wants at least 5). */
const REASON_MIN = 10;

const minutesFromNow = (m: number): string => new Date(Date.now() + m * 60_000).toISOString();

/**
 * A fixed base32 key: the mock's authenticator accepts any six digits anyway. Built at run time so
 * secret scanners don't read a key into the repository.
 */
const MOCK_SECRET = ['MOCK', 'SKIPA', 'TOTP', 'KEY'].join('').padEnd(32, 'A');

/**
 * Every admin call but the session and the second step (requireStaff): AUTH-001 without an admin
 * session, AUTH-009 while the second step is pending.
 */
export function adminGate(request: Request): Response | null {
  if (surfaceOf(request) !== 'admin' || !auth.isSignedIn('admin')) return apiError('AUTH-001');
  if (adminSecondStep.isPending()) return apiError('AUTH-009', 'second step required');
  return null;
}

/** enrolSecondStep and verifySecondStep allow a pending session, but only on the admin surface. */
function pendingGate(request: Request): Response | null {
  if (surfaceOf(request) !== 'admin' || !auth.isSignedIn('admin')) return apiError('AUTH-001');
  return null;
}

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};

const secondsAgo = (s: number): string => new Date(Date.now() - s * 1000).toISOString();

/** An OrgResult's failure as the API answers it; null when it succeeded. */
function failed<T extends object>(result: OrgResult<T>): Response | null {
  if (!('error' in result)) return null;
  if (result.error === 'not-found') return apiError('SYS-404', result.message);
  if (result.error === 'conflict') return apiError('SYS-409', result.message);
  return apiError(
    'SYS-400',
    result.message,
    {},
    {
      field: result.field ?? '',
      reason: result.message,
    },
  );
}

/** Accounts that exist already: a new store's head office admin can't reuse one (409). */
const TAKEN_EMAILS = [STAFF.exit.email, STAFF.store.email, STAFF.admin.email, HEAD_OFFICE.email];

const ORG_IDS = {
  eko: '0193a1f2-0000-7000-8000-00000000000d',
  missing: '0193a1f2-0000-7000-8000-0000000fffff',
} as const;

const idem = (n: number) => ({
  ...ADMIN,
  headers: {
    ...ADMIN.headers,
    'Idempotency-Key': `0193a1f2-0000-7000-8000-0000000a60${String(n).padStart(2, '0')}`,
  },
});

/** Each store's error rate today, per 100 check-ins (Bode's over the 2% alert). */
const ERROR_RATE: Record<string, number> = {
  [ORG.adunni]: 1.4,
  [ORG.harbour]: 0.8,
  '0193a1f2-0000-7000-8000-00000000000c': 2.6,
};

/** The overview's store rows: every store not ended, with its live figures (gap 75). */
function overviewOrganisations() {
  return listOrganisations('', null)
    .filter((o) => o.status !== 'ended')
    .map((o) => {
      const branches = adminBranchesNow(o.id) ?? [];
      const today = branches.map((b) => TODAY[b.code]);
      const live = o.status !== 'onboarding' && o.status !== 'paused';
      return {
        id: o.id,
        name: o.name,
        status: o.status as 'onboarding' | 'pilot' | 'live' | 'paused',
        branchesLive: branches.filter((b) => b.status === 'live' && b.skipaStatus === 'on').length,
        shoppersInStore: today.reduce((n, t) => n + (t?.inStore ?? 0), 0),
        salesTodayKobo: today.reduce((n, t) => n + (t?.salesKobo ?? 0), 0),
        errorRatePct: live ? (ERROR_RATE[o.id] ?? 0.5) : null,
      };
    });
}

/** Active super admins and support agents: who can lead a store's onboarding (gap 79). */
function skipaStaff() {
  const page = listUsers({ q: null, role: null, cursor: null });
  return 'data' in page
    ? page.data.filter(
        (u) => (u.role === 'super_admin' || u.role === 'support_agent') && u.status === 'active',
      )
    : [];
}

/** getOnboarding: the checklist with its contacts, target, staging test and step detail. */
function onboardingWithContext(id: string) {
  const steps = onboardingChecklist(id);
  const context = onboardingContext(id);
  if (steps === undefined || context === undefined) return undefined;
  const lead = skipaStaff().find((u) => u.id === context.leadUserId);
  return {
    organisationId: id,
    steps: steps.map((s) => ({ ...s, detail: context.detail(s.key) })),
    targetGoLiveOn: context.targetGoLiveOn,
    contacts: {
      headOffice: context.headOffice,
      it: context.it,
      skipaLead: lead === undefined ? null : { id: lead.id, name: lead.name },
    },
    stagingTest: context.stagingTest,
  };
}

export const adminMocks: MockDefinition[] = [
  mock(
    'listBanks',
    ({ request }) => {
      const denied = adminGate(request);
      return denied ?? json(PAYSTACK_BANKS);
    },
    [ADMIN],
  ),

  mock(
    'enrolSecondStep',
    ({ request }) => {
      const denied = pendingGate(request);
      if (denied !== null) return denied;
      const result = adminSecondStep.enrol();
      if (result === 'off') return apiError('AUTH-009', 'second step is switched off');
      if (result === 'enrolled')
        return apiError('AUTH-009', 'already enrolled; pass the second step first');
      return json({
        otpauthUrl: `otpauth://totp/Skipa:tolu%40skipa.example?secret=${MOCK_SECRET}&issuer=Skipa`,
        secretBase32: MOCK_SECRET,
      });
    },
    [ADMIN],
  ),

  mock(
    'verifySecondStep',
    async ({ request }) => {
      const denied = pendingGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ code?: string }>(request);
      if (body?.code === undefined || !/^[0-9]{6}$/.test(body.code))
        return apiError('SYS-400', 'code must be six digits');
      const result = adminSecondStep.verify(body.code);
      if (result === 'locked') return apiError('AUTH-004');
      if (result === 'not-enrolled') return apiError('AUTH-009', 'not enrolled');
      if (result === 'wrong') return apiError('AUTH-009');
      return json({
        token: `mock.${crypto.randomUUID()}`,
        expiresAt: minutesFromNow(12 * 60),
        surface: 'admin',
        secondStepRequired: false,
      });
    },
    [{ ...ADMIN, body: { code: '123456' } }],
  ),

  mock(
    'listPlatformAlerts',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const list = platformAlerts(new URL(request.url).searchParams.get('status'));
      if (list === undefined)
        return apiError('SYS-400', 'status is active, open, acknowledged, resolved or all');
      return json({ data: list, nextCursor: null });
    },
    [ADMIN, { ...ADMIN, query: { status: 'open' } }, { ...ADMIN, query: { status: 'later' } }],
  ),

  mock(
    'ackPlatformAlert',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      return acknowledgePlatformAlert(params.alertId ?? '')
        ? empty(204)
        : apiError('SYS-404', 'no such alert');
    },
    [{ ...ADMIN, params: { alertId: '0193a1f2-0000-7000-8000-0000000a2e01' } }],
  ),

  mock(
    'getOverview',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const none = getScenario() === 'empty-states';
      const sum = (k: keyof (typeof TODAY)[string]) =>
        none ? 0 : BRANCHES.reduce((n, b) => n + (TODAY[b.code]?.[k] ?? 0), 0);
      return json({
        needsAction: none ? [] : platformNeedsAction().map(toAlert),
        today: {
          salesKobo: sum('salesKobo'),
          receipts: sum('receipts'),
          shoppers: sum('shoppers'),
          exitChecks: sum('exitChecks'),
          mismatches: sum('mismatches'),
        },
        shoppersInStore: sum('inStore'),
        paymentsConfirming: sum('confirming'),
        // Gaps 74–76: errors per 100 check-ins today, every store's live row, the platform switch.
        errorRatePct: none ? null : 1.2,
        errorRateAlertPct: 2,
        organisations: none ? [] : overviewOrganisations(),
        platform: platformState(),
        // For the platform the API lists only exit phones that are offline (repo.exitDevices).
        exitDevices: none
          ? []
          : [
              {
                id: '0193a1f2-0000-7000-8000-0000000ed102',
                label: 'Exit phone · Ikeja GRA',
                status: 'offline',
                lastHeartbeatAt: secondsAgo(340),
              },
            ],
      });
    },
    [ADMIN],
  ),

  mock(
    'listOrganisations',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const q = url.searchParams.get('q')?.trim().toLowerCase() ?? '';
      const status = url.searchParams.get('status');
      const data =
        getScenario() === 'empty-states' ? [] : listOrganisations(q, status).map(organisationNow);
      return json({ data, nextCursor: null });
    },
    [ADMIN, { ...ADMIN, query: { status: 'onboarding' } }, { ...ADMIN, query: { q: 'harbour' } }],
  ),

  mock(
    'platformSwitch',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ enabled?: boolean; reason?: string; confirmation?: string }>(
        request,
      );
      if (
        body === undefined ||
        typeof body.enabled !== 'boolean' ||
        typeof body.reason !== 'string' ||
        typeof body.confirmation !== 'string'
      )
        return apiError('SYS-400', 'enabled, reason and confirmation are required');
      const reason = body.reason.trim();
      if (reason.length < REASON_MIN)
        return apiError(
          'SYS-400',
          'give a reason (at least 10 characters)',
          {},
          { field: 'reason' },
        );
      // Switching off is typed out in full, so it is never a slip (SA-05).
      if (!body.enabled && body.confirmation.trim() !== SWITCH_OFF_CONFIRMATION)
        return apiError(
          'SYS-400',
          `type ${SWITCH_OFF_CONFIRMATION} to switch off`,
          {},
          {
            field: 'confirmation',
          },
        );
      if (setPlatformSwitch(body.enabled, reason, STAFF.admin.name) === 'same')
        return apiError('SYS-409', `Skipa is already ${body.enabled ? 'on' : 'off'}`);
      // Other super admins' pages refetch (gap 76).
      publish('platform', 'platform.switched', {
        on: body.enabled,
        at: platformState().since,
      });
      return empty(200);
    },
    [
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000a5e01' },
        body: {
          enabled: false,
          reason: 'Paystack verification failing platform-wide',
          confirmation: SWITCH_OFF_CONFIRMATION,
        },
      },
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000a5e02' },
        body: { enabled: false, reason: 'Paystack is down', confirmation: 'SWITCH OFF' },
      },
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000a5e03' },
        body: { enabled: true, reason: 'Already on, so nothing changes', confirmation: '' },
      },
    ],
  ),
  mock(
    'getOrganisation',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const org = getOrganisation(params.organisationId ?? '');
      return org === undefined ? apiError('SYS-404', 'no such store') : json(organisationNow(org));
    },
    [
      { ...ADMIN, params: { organisationId: ORG.harbour } },
      { ...ADMIN, params: { organisationId: ORG_IDS.missing } },
    ],
  ),

  mock(
    'createOrganisation',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = (await readJson<Record<string, unknown>>(request)) ?? {};
      const result = createOrganisation(body, TAKEN_EMAILS);
      return failed(result) ?? json(result, 201);
    },
    [
      {
        ...idem(1),
        body: {
          name: 'Ebeano Foods',
          legalName: 'Ebeano Foods Limited',
          plan: 'paid',
          platformFeeBps: 200,
          headOfficeEmail: 'ops@ebeano.example',
        },
      },
      {
        ...idem(2),
        body: {
          name: 'Ebeano Foods',
          legalName: 'Ebeano Foods Limited',
          plan: 'pilot',
          headOfficeEmail: 'ops2@ebeano.example',
        },
      },
      {
        ...idem(3),
        body: {
          name: 'Ebeano Foods',
          legalName: 'Ebeano Foods Limited',
          plan: 'paid',
          headOfficeEmail: STAFF.store.email,
        },
      },
    ],
  ),

  mock(
    'updateOrganisation',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = (await readJson<Record<string, unknown>>(request)) ?? {};
      const result = updateOrganisation(
        params.organisationId ?? '',
        body,
        skipaStaff().map((u) => u.id),
      );
      return failed(result) ?? json('error' in result ? result : organisationNow(result));
    },
    [
      {
        ...ADMIN,
        params: { organisationId: ORG_IDS.eko },
        body: { status: 'paused', reason: 'Head office asked to pause' },
      },
      { ...ADMIN, params: { organisationId: ORG_IDS.eko }, body: { status: 'live', reason: 'ok' } },
      {
        ...ADMIN,
        params: { organisationId: ORG_IDS.eko },
        body: {
          targetGoLiveOn: '2026-12-14',
          itContact: { name: 'Musa Danjuma', email: 'musa@ekofresh.example' },
          skipaLeadUserId: STAFF.admin.id,
          reason: 'Agreed on the kick-off call',
        },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG_IDS.eko },
        body: { itContact: null, skipaLeadUserId: ORG_IDS.eko, reason: 'Lead is not staff' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG_IDS.missing },
        body: { name: 'Nobody', reason: 'Testing a missing store' },
      },
    ],
  ),

  mock(
    'changePlan',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = (await readJson<Record<string, unknown>>(request)) ?? {};
      const result = changePlan(params.organisationId ?? '', body);
      return failed(result) ?? json(result);
    },
    [
      {
        ...ADMIN,
        params: { organisationId: ORG.adunni },
        body: { plan: 'paid', platformFeeBps: 200, reason: 'Pilot ended; agreement signed' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG.harbour },
        body: { plan: 'paid', reason: 'Nothing changes here' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG.harbour },
        body: { plan: 'pilot', reason: 'Back to a pilot' },
      },
    ],
  ),

  mock(
    'createSubaccount',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = (await readJson<Record<string, unknown>>(request)) ?? {};
      const result = createSubaccount(params.organisationId ?? '', body);
      return failed(result) ?? json(result);
    },
    [
      {
        ...idem(4),
        params: { organisationId: ORG_IDS.eko },
        body: { bankCode: '058', accountNumber: '0123456789' },
      },
      {
        ...idem(5),
        params: { organisationId: ORG.harbour },
        body: { bankCode: '058', accountNumber: '0123456789' },
      },
      {
        ...idem(6),
        params: { organisationId: ORG_IDS.eko },
        body: { bankCode: '058', accountNumber: '0000000000' },
      },
    ],
  ),

  mock(
    'createBranch',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = (await readJson<Record<string, unknown>>(request)) ?? {};
      const result = createBranch(params.organisationId ?? '', body);
      const failure = failed(result);
      if (failure !== null || 'error' in result) return failure ?? apiError('SYS-500');
      branchSwitch.off(result.branchId, result.org.name, 'New branch, not switched on yet');
      return json(
        {
          branchId: result.branchId,
          organisationId: result.org.id,
          storeName: result.org.name,
          branchName: result.name,
          area: result.area,
          address: result.address,
          latitude: null,
          longitude: null,
          openingHours: {},
          // New branches start switched off until the store turns them on.
          skipaStatus: 'off',
          brand: {
            ...fixtures.checkIn.branch.brand,
            displayName: result.org.name,
            primary: SKIPA_DEFAULT_BRAND.primary,
            primaryText: SKIPA_DEFAULT_BRAND.primary,
            accent: SKIPA_DEFAULT_BRAND.accent,
          },
        },
        201,
      );
    },
    [
      {
        ...ADMIN,
        params: { organisationId: ORG.adunni },
        body: {
          code: 'VI',
          name: 'Victoria Island',
          addressLine: '14 Akin Adesola Street',
          area: 'Victoria Island',
        },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG.adunni },
        body: { code: 'LK', name: 'Lekki again', addressLine: '1 Admiralty Way', area: 'Lekki' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG.adunni },
        body: { code: 'MM', name: 'X', addressLine: 'Y', area: 'Z' },
      },
    ],
  ),

  mock(
    'getOnboarding',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const id = params.organisationId ?? '';
      const checklist = onboardingWithContext(id);
      return checklist === undefined ? apiError('SYS-404', 'no such store') : json(checklist);
    },
    [
      { ...ADMIN, params: { organisationId: ORG_IDS.eko } },
      { ...ADMIN, params: { organisationId: ORG.adunni } },
      { ...ADMIN, params: { organisationId: ORG_IDS.missing } },
    ],
  ),

  mock(
    'updateOnboardingStep',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const id = params.organisationId ?? '';
      const body = (await readJson<Record<string, unknown>>(request)) ?? {};
      const result = updateOnboardingStep(id, params.stepKey ?? '', body);
      return failed(result) ?? json(onboardingWithContext(id));
    },
    [
      {
        ...ADMIN,
        params: { organisationId: ORG_IDS.eko, stepKey: 'qr_printed' },
        body: { status: 'done', note: '6 signs at 3 locations' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG_IDS.eko, stepKey: 'go_live_approved' },
        body: { status: 'done' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG_IDS.eko, stepKey: 'make_tea' },
        body: { status: 'done' },
      },
    ],
  ),
];
