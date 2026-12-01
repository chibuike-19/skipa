// Store dashboard (F5, brief §6.3). Who is signed in decides the scope: Bisi Kalu (store manager,
// Lekki Phase 1) or Femi Ogunleye (head office, both Adunni Mart branches and organisation-wide
// alerts), as the API scopes by role and branch (AD §6.3, DM-04).
import { apiError, empty, json, mock, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { HEAD_OFFICE, STAFF, type StoreAlert } from '../seed.ts';
import { auth, storeAlerts } from '../state.ts';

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
];
