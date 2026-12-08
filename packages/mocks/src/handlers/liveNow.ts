// Live view's two lists (SD-Live), as apps/api live/shoppers-now.ts and live/activity.ts answer
// them: who is in the store now (open sessions active in the last 30 minutes, longest in store
// first) and the activity feed (the newest 50 check-ins, payments, exit checks, refund requests and
// tickets since the start of today in Lagos, or `since`). Shoppers appear by the store label only.
import { apiError, json, mock, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, branchById, HEAD_OFFICE, STAFF } from '../seed.ts';
import { scopeOf, storeUser, TODAY } from './store.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';

const minutesAgo = (m: number): string => new Date(Date.now() - m * 60_000).toISOString();

/** Store labels: a name for a shopper who shares their profile, else a masked number, or Guest. */
const LABELS = [
  'Guest',
  'Ngozi A.',
  'Guest',
  'Tunde B.',
  'Guest',
  'Shopper · 803 *** 1180',
  'Halima S.',
  'Guest',
  'Shopper · 816 *** 2201',
] as const;

function shoppersAt(branchId: string) {
  const seed = branchById(branchId);
  const today = seed === undefined ? undefined : TODAY[seed.code];
  if (seed === undefined || today === undefined) return [];
  return Array.from({ length: today.inStore }, (_, i) => {
    const minutes = 31 - ((i * 7) % 30);
    const items = (i * 5 + 3) % 22;
    return {
      sessionId: `0193a1f2-0000-7000-8a00-${seed.code.charCodeAt(0).toString(16)}${String(i).padStart(10, '0')}`,
      branchId,
      branchName: seed.branch.branchName,
      shopperLabel: LABELS[i % LABELS.length] ?? 'Guest',
      // As many paying as payments confirming at the branch.
      state: i < today.confirming ? ('paying' as const) : ('shopping' as const),
      itemCount: items,
      cartValueKobo: items * 237_500,
      startedAt: minutesAgo(minutes),
      lastActivityAt: minutesAgo(Math.min(minutes, (i % 4) + 1)),
    };
  });
}

type Kind = 'check_in' | 'paid' | 'exit_check' | 'refund_requested' | 'ticket';

/** Today's activity at a branch, newest first (canvas Feed: 14:27–14:41 at Lekki). */
function activityAt(branchId: string) {
  const seed = branchById(branchId);
  if (seed === undefined) return [];
  const code = seed.code;
  const item = (
    n: number,
    kind: Kind,
    minutes: number,
    shopperLabel: string,
    amountKobo: number | null,
    reference: string | null,
    detail: string | null,
  ) => ({
    id: `0193a1f2-0000-7000-8ac0-${code.charCodeAt(0).toString(16)}${String(n).padStart(10, '0')}`,
    kind,
    at: minutesAgo(minutes),
    branchId,
    branchName: seed.branch.branchName,
    shopperLabel,
    amountKobo,
    reference,
    detail,
  });
  if (code !== 'LK')
    // A quieter branch (Ikeja): a payment, a check-in and a ticket, a few minutes apart.
    return [
      item(1, 'paid', 4, 'Tunde B.', 1_820_000, `SKP-${code}-03317`, 'ussd'),
      item(2, 'check_in', 9, 'Guest', null, null, 'store_qr'),
      item(3, 'ticket', 22, 'Shopper · 816 *** 2201', null, null, 'payment'),
    ];
  return [
    item(1, 'paid', 1, 'Guest', 895_000, `SKP-${code}-04831`, 'bank_transfer'),
    item(2, 'exit_check', 3, 'Ngozi A.', 3_130_000, `SKP-${code}-04829`, 'clear'),
    item(3, 'paid', 6, 'Ngozi A.', 3_130_000, `SKP-${code}-04829`, 'card'),
    item(4, 'exit_check', 11, 'Guest', 1_315_000, `SKP-${code}-04821`, 'mismatch'),
    item(5, 'refund_requested', 13, 'Halima S.', 1_245_000, `SKP-${code}-04815`, 'charged_twice'),
    item(6, 'check_in', 15, 'Guest', null, null, 'store_qr'),
    item(7, 'check_in', 26, 'Tunde B.', null, null, 'skipa_home_scan'),
  ];
}

/** The start of today in Lagos (WAT, UTC+1, no daylight saving). */
function startOfTodayLagos(now = new Date()): Date {
  const lagos = new Date(now.getTime() + 60 * 60_000);
  return new Date(
    Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate()) - 60 * 60_000,
  );
}

const WEEK_MS = 7 * 24 * 60 * 60_000;

export const liveNowMocks: MockDefinition[] = [
  mock(
    'listShoppersNow',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const all =
        getScenario() === 'empty-states'
          ? []
          : scope
              .flatMap(shoppersAt)
              .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
      return json({ total: all.length, data: all.slice(0, 100) });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
      { headers: AS_STORE },
    ],
  ),

  mock(
    'listLiveActivity',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const raw = url.searchParams.get('since');
      const since = raw === null ? startOfTodayLagos() : new Date(raw);
      if (Number.isNaN(since.getTime()) || Date.now() - since.getTime() > WEEK_MS)
        return apiError(
          'SYS-400',
          'since must be a time within the last 7 days',
          {},
          {
            field: 'since',
          },
        );
      const data =
        getScenario() === 'empty-states'
          ? []
          : scope
              .flatMap(activityAt)
              .filter((a) => Date.parse(a.at) >= since.getTime())
              .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
              .slice(0, 50);
      return json({ from: since.toISOString(), data });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
      { headers: AS_STORE, signIn: HEAD, query: { since: '2020-01-01T00:00:00Z' } },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
    ],
  ),
];
