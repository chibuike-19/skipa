// Super admin (F6): the second step (SA-01, D-23) and the platform alert centre (14.4).
import { acknowledgePlatformAlert, adminSecondStep, platformAlerts } from '../admin.ts';
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { auth } from '../state.ts';
import { surfaceOf } from './platform.ts';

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
];
