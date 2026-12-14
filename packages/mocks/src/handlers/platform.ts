// System, Identity, Auth, Account, Analytics, Monitoring: what the four app shells call (F0).
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { branchById, STAFF, type Surface } from '../seed.ts';
import { adminSecondStep } from '../admin.ts';
import { auth, storePlan, type OtpPurpose } from '../state.ts';
import { streamTickets } from '../stream-tickets.ts';

/** Which app is calling: the client sends `X-Skipa-Client: <app>/<version>` (brief §4). */
export function surfaceOf(request: Request): Surface | undefined {
  const app = request.headers.get('X-Skipa-Client')?.split('/')[0];
  return app === 'shopper' || app === 'exit' || app === 'store' || app === 'admin'
    ? app
    : undefined;
}

/**
 * Sign-in codes are bound to the device that asked (identity/routes.ts): without `X-Skipa-Device`
 * the API refuses `requestOtp` and `verifyOtp`, for staff too.
 */
const noDevice = (request: Request): Response | null =>
  request.headers.has('X-Skipa-Device') ? null : apiError('AUTH-001', 'device token required');

const DEVICE = { 'X-Skipa-Device': 'mock.device' };

const minutesFromNow = (m: number): string => new Date(Date.now() + m * 60_000).toISOString();

function mask(destination: string): string {
  if (destination.includes('@')) {
    const [user = '', domain = ''] = destination.split('@');
    return `${user.slice(0, 1)}***@${domain}`;
  }
  return `${destination.slice(0, 4)} *** *** ${destination.slice(-4)}`;
}

const INVITES: Record<
  string,
  { email: string; role: string; organisationName: string; status: string }
> = {
  'inv-exit': {
    email: STAFF.exit.email,
    role: 'exit_checker',
    organisationName: 'Adunni Mart',
    status: 'pending',
  },
  // A new store manager's dashboard invite (Store-B01); exit invites opened there say so.
  'inv-store': {
    email: STAFF.store.email,
    role: 'store_manager',
    organisationName: 'Adunni Mart',
    status: 'pending',
  },
  'inv-used': {
    email: STAFF.exit.email,
    role: 'exit_checker',
    organisationName: 'Adunni Mart',
    status: 'accepted',
  },
};

const STAFF_SURFACE = { staff_sign_in: undefined, admin_sign_in: 'admin' } as const;

export const OTP = {
  /** Any other 6 digits sign in. */
  wrongCode: '000000',
  expiredCode: '111111',
  /** A shopper signing in with this number has no account; any other number does. */
  noAccountPhone: '+2348099990000',
} as const;

export const platformMocks: MockDefinition[] = [
  mock('healthLive', () => json({ status: 'ok', release: 'api@mock' })),

  mock(
    'registerDevice',
    () => json({ deviceId: crypto.randomUUID(), deviceToken: `mock.${crypto.randomUUID()}` }, 201),
    [{ body: { platform: 'web', appVersion: 'shopper@0.0.0', browser: 'Chrome 141' } }],
  ),

  // Guests swap the device token for a one-minute ticket before opening the stream.
  mock(
    'createStreamTicket',
    ({ request }) => {
      if (request.headers.get('X-Skipa-Device') === null)
        return apiError('AUTH-001', 'device token required');
      return json(streamTickets.issue(), 201);
    },
    [{ headers: DEVICE }, {}],
  ),

  mock(
    'requestOtp',
    async ({ request }) => {
      const refused = noDevice(request);
      if (refused !== null) return refused;
      const body = await readJson<{
        destination?: string;
        purpose?: string;
        surface?: 'exit' | 'store' | 'admin';
      }>(request);
      if (body?.destination === undefined || body.purpose === undefined)
        return apiError('SYS-400', 'destination and purpose are required');
      const surface: Surface =
        body.purpose === 'shopper_register' || body.purpose === 'shopper_sign_in'
          ? 'shopper'
          : (STAFF_SURFACE[body.purpose as keyof typeof STAFF_SURFACE] ?? body.surface ?? 'store');
      const challengeId = auth.startChallenge(
        surface,
        body.destination,
        body.purpose as OtpPurpose,
      );
      return json(
        {
          challengeId,
          destinationMasked: mask(body.destination),
          expiresAt: minutesFromNow(10),
          resendAfter: minutesFromNow(1),
        },
        201,
      );
    },
    [
      { headers: DEVICE, body: { destination: '+2348030004471', purpose: 'shopper_sign_in' } },
      {
        headers: DEVICE,
        body: {
          destination: 'chidi.o@adunnimart.example',
          purpose: 'staff_sign_in',
          surface: 'exit',
        },
      },
      // No device: AUTH-001, as the API answers.
      { body: { destination: 'chidi.o@adunnimart.example', purpose: 'staff_sign_in' } },
    ],
  ),

  mock(
    'verifyOtp',
    async ({ request }) => {
      const refused = noDevice(request);
      if (refused !== null) return refused;
      const body = await readJson<{ challengeId?: string; code?: string }>(request);
      const challenge =
        body?.challengeId === undefined ? undefined : auth.challenge(body.challengeId);
      if (challenge === undefined || body?.challengeId === undefined)
        return apiError('AUTH-003', 'unknown or expired challenge');
      if (auth.isLocked(body.challengeId)) return apiError('AUTH-004');
      if (body.code === OTP.wrongCode) {
        return auth.failAttempt(body.challengeId) ? apiError('AUTH-004') : apiError('AUTH-002');
      }
      if (body.code === OTP.expiredCode) return apiError('AUTH-003');
      // Shopper registration returns a registration token for /v1/auth/register; every other
      // purpose signs in (contract: verifyOtp summary).
      if (challenge.purpose === 'shopper_register') {
        return json({
          token: auth.startRegistration(challenge.destination),
          expiresAt: minutesFromNow(30),
          surface: 'shopper',
        });
      }
      // Only after a correct code, which is then used up: trying it again says it has expired.
      if (challenge.purpose === 'shopper_sign_in' && challenge.destination === OTP.noAccountPhone) {
        auth.spendChallenge(body.challengeId);
        return apiError('SYS-404', 'no shopper with this phone number');
      }
      auth.signIn(challenge.surface, challenge.destination);
      // Only super admins are asked for the second step, and only with the flag on (D-23).
      const secondStepRequired = challenge.surface === 'admin' && adminSecondStep.begin();
      return json({
        token: `mock.${crypto.randomUUID()}`,
        expiresAt: minutesFromNow(12 * 60),
        surface: challenge.surface,
        ...(challenge.surface === 'admin' && { secondStepRequired }),
      });
    },
    // Unknown challenge in a fresh state: exercises the AUTH-003 path against the contract.
    [
      {
        headers: DEVICE,
        body: { challengeId: '0193a1f2-0000-7000-8000-0000000000ff', code: '123456' },
      },
    ],
  ),

  // Staff invites (RB-03): `inv-exit` is Chidi's pending exit invite; `inv-used` was accepted.
  mock(
    'getInvite',
    ({ params }) => {
      const invite = INVITES[params.token ?? ''];
      return invite === undefined
        ? apiError('SYS-404', 'no invite with this token')
        : json({ ...invite });
    },
    [{ params: { token: 'inv-exit' } }, { params: { token: 'inv-unknown' } }],
  ),

  mock(
    'getSession',
    ({ request }) => {
      const surface = surfaceOf(request);
      if (surface === undefined || surface === 'shopper' || !auth.isSignedIn(surface))
        return apiError('AUTH-001');
      // The dashboard is Bisi (manager) or Femi (head office), by the email that signed in.
      const me = surface === 'store' ? auth.storeUser() : STAFF[surface];
      return json({
        ...me,
        ...(surface === 'store' ? { plan: storePlan(auth.storeUser()) } : {}),
        // The mocks' dashboard is Adunni Mart's; the Skipa team has no store.
        organisationName: surface === 'store' ? 'Adunni Mart' : null,
        branchIds: [...me.branchIds],
        branches: me.branchIds.flatMap((id) => {
          const seed = branchById(id);
          return seed === undefined ? [] : [{ id, name: seed.branch.branchName, code: seed.code }];
        }),
        permissions: [...me.permissions],
      });
    },
    [{ headers: { 'X-Skipa-Client': 'store/0.0.0' } }],
  ),

  mock(
    'signOut',
    ({ request }) => {
      const surface = surfaceOf(request);
      if (surface !== undefined) auth.signOut(surface);
      if (surface === 'admin') adminSecondStep.end();
      return empty(204);
    },
    [{ headers: { 'X-Skipa-Client': 'store/0.0.0' } }],
  ),

  mock(
    'registerShopper',
    async ({ request }) => {
      const body = await readJson<{
        registrationToken?: string;
        name?: string;
        email?: string;
        privacyNoticeVersion?: string;
        marketingConsent?: boolean;
        emailReceipts?: boolean;
      }>(request);
      if (
        body?.registrationToken === undefined ||
        body.name === undefined ||
        body.name.trim().length < 2 ||
        body.privacyNoticeVersion === undefined ||
        body.marketingConsent === undefined
      )
        return apiError(
          'SYS-400',
          'registrationToken, name, privacyNoticeVersion and marketingConsent are required',
        );
      const ok = auth.completeRegistration(body.registrationToken, {
        name: body.name.trim(),
        ...(body.email === undefined ? {} : { email: body.email }),
        ...(body.emailReceipts === undefined ? {} : { emailReceipts: body.emailReceipts }),
        marketingConsent: body.marketingConsent,
      });
      if (!ok) return apiError('AUTH-003', 'unknown or used registration token');
      return json(
        {
          token: `mock.${crypto.randomUUID()}`,
          expiresAt: minutesFromNow(90 * 24 * 60),
          surface: 'shopper',
        },
        201,
      );
    },
    [
      {
        body: {
          registrationToken: 'reg.unknown',
          name: 'Ngozi Adeyemi',
          privacyNoticeVersion: '2026-11',
          marketingConsent: false,
        },
      },
    ],
  ),

  mock(
    'getMe',
    () => (auth.isSignedIn('shopper') ? json({ ...auth.shopper() }) : apiError('AUTH-001')),
    [{ headers: { 'X-Skipa-Client': 'shopper/0.0.0' } }],
  ),

  mock(
    'updateMe',
    async ({ request }) => {
      if (!auth.isSignedIn('shopper')) return apiError('AUTH-001');
      const body = await readJson<Record<string, unknown>>(request);
      const allowed = ['name', 'email', 'avatar', 'emailReceipts', 'marketingConsent'];
      const patch = Object.fromEntries(
        Object.entries(body ?? {}).filter(([k]) => allowed.includes(k)),
      );
      return json({ ...auth.updateShopper(patch) });
    },
    [{ body: { avatar: 'ata' } }],
  ),

  mock(
    'saveTourProgress',
    async ({ request }) => {
      const body = await readJson<{ status?: string; stepReached?: number }>(request);
      return body?.status === undefined || body.stepReached === undefined
        ? apiError('SYS-400', 'status and stepReached are required')
        : empty(204);
    },
    [
      { params: { tourKey: 'skipa_home' }, body: { status: 'completed', stepReached: 4 } },
      { params: { tourKey: 'store_first_visit' }, body: { status: 'skipped', stepReached: 2 } },
    ],
  ),

  mock(
    'ingestEvents',
    async ({ request }) => {
      const body = await readJson<{ events?: unknown[] }>(request);
      return Array.isArray(body?.events)
        ? empty(202)
        : apiError('SYS-400', 'events must be an array');
    },
    [
      {
        body: {
          events: [
            {
              clientEventId: '0193a1f2-0000-7000-8000-0000000000e1',
              name: 'skipa_home_viewed',
              occurredAt: '2026-11-26T10:00:00Z',
              screen: 'home',
              networkType: '4g',
              properties: { tab: 'home' },
            },
          ],
        },
      },
    ],
  ),

  // GlitchTip tunnel: the API forwards the envelope. The mock just accepts it.
  mock('sentryTunnel', () => empty(200), [{ body: undefined }]),
];
