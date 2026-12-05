// Super admin · Configuration (SA-Config: 11.1, SA-04, CS-06, 7.2, NT-03), as apps/api
// tenancy/admin-routes.ts and notifications/routes.ts answer them. Everyone signed in to the admin
// reads; the API keeps changes to `admin.flags` and `admin.config` (the mocks have one super admin).
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { platformConfig, type ConfigFailure } from '../platformConfig.ts';
import { ORG } from '../seed.ts';
import { adminGate } from './admin.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};

const failed = (f: ConfigFailure) => apiError('SYS-400', f.message, {}, { field: f.field });

export const adminConfigMocks: MockDefinition[] = [
  mock('listFlags', ({ request }) => adminGate(request) ?? json(platformConfig.flags() as never), [
    ADMIN,
  ]),

  mock(
    'updateFlag',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<Record<string, unknown>>(request);
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const out = platformConfig.updateFlag(params.flagKey ?? '', body);
      if (out === 'not-found') return apiError('SYS-404', `no flag ${params.flagKey ?? ''}`);
      if ('field' in out) return failed(out);
      return json(out as never);
    },
    [
      {
        ...ADMIN,
        params: { flagKey: 'first_time_tours' },
        body: {
          enabled: true,
          rollout: { organisationIds: [ORG.adunni, ORG.harbour], percent: 100 },
          reason: 'Tours tested well at Adunni',
        },
      },
      { ...ADMIN, params: { flagKey: 'referrals' }, body: { enabled: true, reason: 'Try' } },
      {
        ...ADMIN,
        params: { flagKey: 'referrals' },
        body: { rollout: { percent: 120 }, reason: 'Half of shoppers' },
      },
      { ...ADMIN, params: { flagKey: 'no_such_flag' }, body: { reason: 'Turning it on' } },
    ],
  ),

  mock(
    'getPlatformSettings',
    ({ request }) => adminGate(request) ?? json(platformConfig.settings() as never),
    [ADMIN],
  ),

  mock(
    'updatePlatformSettings',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<Record<string, unknown>>(request);
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const out = platformConfig.updateSettings(body);
      if ('field' in out) return failed(out);
      return json(out as never);
    },
    [
      { ...ADMIN, body: { emailDailyReserve: 50 } },
      {
        ...ADMIN,
        body: {
          timeouts: {
            shopperIdleDays: 90,
            exitIdleHours: 12,
            storeIdleHours: 8,
            adminIdleMinutes: 20,
            adminAbsoluteHours: 12,
          },
        },
      },
      { ...ADMIN, body: { emailDailyReserve: 400 } },
      { ...ADMIN, body: {} },
    ],
  ),

  mock(
    'listStandardCategories',
    ({ request }) => adminGate(request) ?? json(platformConfig.categories() as never),
    [ADMIN],
  ),

  mock(
    'createStandardCategory',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<Record<string, unknown>>(request);
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const out = platformConfig.createCategory(body);
      if (out === 'exists')
        return apiError('SYS-409', `a category with key ${String(body.key)} exists`);
      if ('field' in out) return failed(out);
      return json(out as never, 201);
    },
    [
      {
        ...ADMIN,
        body: {
          id: '0193a1f2-0000-7000-8000-0000000c0fff',
          key: 'pharmacy',
          name: 'Pharmacy',
          description: 'Over-the-counter medicines',
          defaultCheckLevel: 'extra',
          active: true,
        },
      },
      {
        ...ADMIN,
        body: {
          id: '0193a1f2-0000-7000-8000-0000000c0ffe',
          key: 'snacks',
          name: 'Snacks',
          defaultCheckLevel: 'standard',
          active: true,
        },
      },
      {
        ...ADMIN,
        body: {
          id: '0193a1f2-0000-7000-8000-0000000c0ffd',
          key: 'Big Toys!',
          name: 'Toys',
          defaultCheckLevel: 'standard',
          active: true,
        },
      },
    ],
  ),

  mock(
    'listTemplates',
    ({ request }) => adminGate(request) ?? json(platformConfig.templates() as never),
    [ADMIN],
  ),

  mock(
    'saveTemplate',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<Record<string, unknown>>(request);
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const key = params.templateKey ?? '';
      const channel = params.channel ?? '';
      const out = platformConfig.saveTemplate(key, channel, body);
      if (out === 'not-found') return apiError('SYS-404', `no ${channel} template ${key}`);
      if ('field' in out) return failed(out);
      return json(out as never);
    },
    [
      {
        ...ADMIN,
        params: { templateKey: 'exit_offline', channel: 'email' },
        body: {
          subject: 'Exit phone offline at {{branchName}}',
          body: '{{deviceLabel}} at {{branchName}} is offline since {{since}}.',
          activate: true,
        },
      },
      {
        ...ADMIN,
        params: { templateKey: 'shopper_code', channel: 'sms' },
        body: { body: 'Your code is {{code}} for {{storeName}}.' },
      },
      {
        ...ADMIN,
        params: { templateKey: 'staff_code', channel: 'telegram' },
        body: { body: 'Code {{code}}' },
      },
    ],
  ),
];
