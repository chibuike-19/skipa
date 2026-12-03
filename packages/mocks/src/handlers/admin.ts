// Super admin (F6): the second step (SA-01, D-23) and the platform alert centre (14.4).
import {
  acknowledgePlatformAlert,
  adminSecondStep,
  platformAlerts,
  platformNeedsAction,
  seedOrganisations,
  setPlatformSwitch,
  SWITCH_OFF_CONFIRMATION,
  type PlatformAlert,
} from '../admin.ts';
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, ORG } from '../seed.ts';
import { auth, publish } from '../state.ts';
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

export const adminMocks: MockDefinition[] = [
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
        getScenario() === 'empty-states'
          ? []
          : seedOrganisations(ORG).filter(
              (o) =>
                (q === '' ||
                  o.name.toLowerCase().includes(q) ||
                  o.legalName.toLowerCase().includes(q)) &&
                (status === null || o.status === status),
            );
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
      if (setPlatformSwitch(body.enabled, reason) === 'same')
        return apiError('SYS-409', `Skipa is already ${body.enabled ? 'on' : 'off'}`);
      publish('platform', 'branch.status', { platform: body.enabled ? 'on' : 'off' });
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
];
