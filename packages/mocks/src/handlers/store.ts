// Store dashboard (F5, brief §6.3). Who is signed in decides the scope: Bisi Kalu (store manager,
// Lekki Phase 1) or Femi Ogunleye (head office, both Adunni Mart branches and organisation-wide
// alerts), as the API scopes by role and branch (AD §6.3, DM-04).
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, branchById, HEAD_OFFICE, STAFF, type StoreAlert } from '../seed.ts';
import { auth, branchSwitch, branchSwitchedOff, storeAlerts } from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;

/** The signed-in dashboard user, or the error the API would answer. */
function storeUser(): typeof STAFF.store | typeof HEAD_OFFICE | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  return auth.storeUser();
}

/** The contract's Alert: the mock's branch scope stays behind. */
function toAlert(a: StoreAlert): Omit<StoreAlert, 'branchId'> {
  const { id, code, severity, status, title, body, firstSeenAt, linkPath } = a;
  return { id, code, severity, status, title, body, firstSeenAt, linkPath: linkPath ?? null };
}

const secondsAgo = (s: number): string => new Date(Date.now() - s * 1000).toISOString();

/** Today at each Adunni Mart branch (canvas SD-Live: Lekki ₦1,284,600 from 41 receipts). */
const TODAY: Record<
  string,
  {
    salesKobo: number;
    receipts: number;
    shoppers: number;
    inStore: number;
    confirming: number;
    exitChecks: number;
    mismatches: number;
  }
> = {
  LK: {
    salesKobo: 128_460_000,
    receipts: 41,
    shoppers: 64,
    inStore: 23,
    confirming: 2,
    exitChecks: 38,
    mismatches: 1,
  },
  IK: {
    salesKobo: 61_230_000,
    receipts: 19,
    shoppers: 31,
    inStore: 9,
    confirming: 0,
    exitChecks: 17,
    mismatches: 2,
  },
};

/** The branches a request may see: one in scope, or all of the person's (omitted). */
function scopeOf(
  user: typeof STAFF.store | typeof HEAD_OFFICE,
  branchId: string | null,
): string[] | Response {
  const mine = user.branchIds as readonly string[];
  if (branchId === null) return [...mine];
  if (!mine.includes(branchId)) return apiError('AUTH-005');
  return [branchId];
}

const ALERT_STATUSES = new Set(['open', 'acknowledged', 'resolved']);

export const storeMocks: MockDefinition[] = [
  // Needs action and the bell (SD-Live, AD-05): open alerts first; `status` is a comma list.
  mock(
    'listStoreAlerts',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const wanted = (url.searchParams.get('status') ?? 'open').split(',');
      if (wanted.some((s) => !ALERT_STATUSES.has(s)))
        return apiError('SYS-400', 'status must be open, acknowledged or resolved');
      const orgWide = user.role === 'head_office_admin';
      const data =
        getScenario() === 'empty-states'
          ? []
          : storeAlerts
              .list(user.branchIds)
              .filter((a) => (a.branchId !== null || orgWide) && wanted.includes(a.status))
              .map(toAlert);
      return json({ data, nextCursor: null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'open,acknowledged' } },
      { headers: AS_STORE },
    ],
  ),

  mock(
    'ackStoreAlert',
    ({ params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const alert = storeAlerts.get(params.alertId ?? '');
      const visible =
        alert !== undefined &&
        (alert.branchId === null
          ? user.role === 'head_office_admin'
          : (user.branchIds as readonly string[]).includes(alert.branchId));
      if (!visible) return apiError('SYS-404', 'no alert with this id');
      if (alert.status !== 'open') return apiError('SYS-409', 'alert is not open');
      alert.status = 'acknowledged';
      return empty(204);
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { alertId: '0193a1f2-0000-7000-8000-0000000a1e01' },
      },
      // Head office's organisation alert is not the manager's to see.
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { alertId: '0193a1f2-0000-7000-8000-0000000a1e04' },
      },
    ],
  ),

  // Live view (SD-Live, SD-01, SD-04): today's numbers, exit phones and Needs action, oldest first.
  mock(
    'getLive',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const none = getScenario() === 'empty-states';
      const seeds = scope.flatMap((id) => {
        const seed = branchById(id);
        return seed === undefined ? [] : [seed];
      });
      const sum = (k: keyof (typeof TODAY)[string]) =>
        none ? 0 : seeds.reduce((n, b) => n + (TODAY[b.code]?.[k] ?? 0), 0);
      const orgWide =
        url.searchParams.get('branchId') === null && user.role === 'head_office_admin';
      const needsAction = none
        ? []
        : storeAlerts
            .list(scope)
            .filter((a) => a.status === 'open' && (a.branchId !== null || orgWide))
            .sort((a, b) => Date.parse(a.firstSeenAt) - Date.parse(b.firstSeenAt))
            .map(toAlert);
      return json({
        shoppersInStore: sum('inStore'),
        paymentsConfirming: sum('confirming'),
        today: {
          salesKobo: sum('salesKobo'),
          receipts: sum('receipts'),
          shoppers: sum('shoppers'),
          exitChecks: sum('exitChecks'),
          mismatches: sum('mismatches'),
        },
        exitDevices: none
          ? []
          : seeds.map((b, i) => ({
              id: `0193a1f2-0000-7000-8000-0000000ed0${String(i + 1).padStart(2, '0')}`,
              label: `Exit phone · ${b.branch.branchName}`,
              status: 'online',
              lastHeartbeatAt: secondsAgo(8),
            })),
        needsAction,
      });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        query: { branchId: BRANCHES.find((b) => b.code === 'IK')?.branch.branchId ?? '' },
      },
      { headers: AS_STORE },
    ],
  ),

  // Switch Skipa off or on at a branch (SD-03): a reason is required and logged; asking for the
  // state a branch is already in changes nothing (the API's rule). Shoppers' check-ins follow it.
  mock(
    'switchOffBranch',
    async ({ request, params }) => switchBranch(request, params.branchId ?? '', false),
    [
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005f1' },
        signIn: MANAGER,
        params: { branchId: BRANCHES[0]?.branch.branchId ?? '' },
        body: { reason: 'POS is down; can’t post sales' },
      },
    ],
  ),
  mock(
    'switchOnBranch',
    async ({ request, params }) => switchBranch(request, params.branchId ?? '', true),
    [
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005f2' },
        signIn: MANAGER,
        params: { branchId: BRANCHES[0]?.branch.branchId ?? '' },
        body: { reason: 'POS is back' },
      },
    ],
  ),
];

async function switchBranch(request: Request, branchId: string, on: boolean): Promise<Response> {
  const user = storeUser();
  if (user instanceof Response) return user;
  const scope = scopeOf(user, branchId);
  if (scope instanceof Response) return scope;
  const seed = branchById(branchId);
  if (seed === undefined) return apiError('SYS-404', 'no branch with this id');
  const body = await readJson<{ reason?: string }>(request);
  const reason = body?.reason?.trim() ?? '';
  if (reason === '') return apiError('SYS-400', 'a reason is required');
  if (on) branchSwitch.on(branchId);
  else branchSwitch.off(branchId, user.name, reason);
  return json({ ...seed.branch, skipaStatus: branchSwitchedOff(branchId) ? 'off' : 'on' });
}
