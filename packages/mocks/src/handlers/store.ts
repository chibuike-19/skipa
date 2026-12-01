// Store dashboard (F5, brief §6.3). Who is signed in decides the scope: Bisi Kalu (store manager,
// Lekki Phase 1) or Femi Ogunleye (head office, both Adunni Mart branches and organisation-wide
// alerts), as the API scopes by role and branch (AD §6.3, DM-04).
import { canDecide, paymentRecordProblem, type RefundMethod } from '@skipa/domain/refunds';

import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import {
  BRANCHES,
  branchById,
  HEAD_OFFICE,
  seedCheckerSignals,
  seedExitLog,
  STAFF,
  TOBI,
  type SeedExitLogRow,
  type StoreAlert,
} from '../seed.ts';
import {
  auth,
  branchSwitch,
  branchSwitchedOff,
  exitChecks,
  storeAlerts,
  storeRefunds,
  type MockExitCheck,
} from '../state.ts';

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

const REFUND_STATUSES = new Set([
  'requested',
  'awaiting_head_office',
  'approved',
  'declined',
  'paid',
]);

/** Seeded refunds the samples act on (seed.ts seedStoreRefunds). */
const SEEDED = {
  toDecide: '0193a1f2-0000-7000-8000-00000000f001',
  headOffice: '0193a1f2-9999-7000-8000-000000000001',
  toRecord: '0193a1f2-0000-7000-8000-00000000f004',
} as const;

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

  // Refunds (SD-Refunds, AD-07, PY-07–10): the store decides and records the payment it made
  // outside Skipa. `status` is a comma list; head office may narrow to one branch.
  mock(
    'listRefunds',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const status = url.searchParams.get('status');
      const wanted = status === null || status === '' ? null : status.split(',');
      if (wanted?.some((s) => !REFUND_STATUSES.has(s)))
        return apiError('SYS-400', 'unknown status');
      const data =
        getScenario() === 'empty-states'
          ? []
          : storeRefunds.list(scope).filter((r) => wanted === null || wanted.includes(r.status));
      return json({ data, nextCursor: null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER, query: { status: 'requested,approved' } },
      { headers: AS_STORE, signIn: HEAD },
      { headers: AS_STORE, signIn: MANAGER, query: { status: 'refunded' } },
      { headers: AS_STORE },
    ],
  ),
  mock(
    'approveRefund',
    async ({ request, params }) => decide(request, params.refundId ?? '', 'approved'),
    [
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005a1' },
        signIn: MANAGER,
        params: { refundId: SEEDED.toDecide },
        body: { note: 'Two charges on Paystack' },
      },
      // Above the limit: head office decides (PAY-021).
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005a2' },
        signIn: MANAGER,
        params: { refundId: SEEDED.headOffice },
        body: {},
      },
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005a3' },
        signIn: HEAD,
        params: { refundId: SEEDED.headOffice },
        body: {},
      },
    ],
  ),
  mock(
    'declineRefund',
    async ({ request, params }) => decide(request, params.refundId ?? '', 'declined'),
    [
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005d1' },
        signIn: MANAGER,
        params: { refundId: SEEDED.toDecide },
        body: { reason: 'Our exit check matched all 9 items when you left.' },
      },
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005d2' },
        signIn: MANAGER,
        params: { refundId: SEEDED.toDecide },
        body: { reason: '      ' },
      },
    ],
  ),
  mock(
    'recordRefundPayment',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const entry = refundInScope(user, params.refundId ?? '');
      if (entry instanceof Response) return entry;
      const { refund } = entry;
      if (refund.status !== 'approved')
        return apiError(
          'SYS-409',
          refund.status === 'paid'
            ? 'refund payment already recorded'
            : `refund is ${refund.status}: approve it first`,
        );
      const body = await readJson<{
        method?: RefundMethod;
        paidAt?: string;
        reference?: string;
        note?: string;
      }>(request);
      if (body?.method === undefined || body.paidAt === undefined)
        return apiError('SYS-400', 'method and paidAt are required');
      const paidAt = new Date(body.paidAt);
      const problem = paymentRecordProblem(
        { method: body.method, paidAt, reference: body.reference },
        { requestedAt: new Date(refund.createdAt), now: new Date() },
      );
      if (problem === 'reference_required')
        return apiError('PAY-023', 'bank transfers need the transfer reference');
      if (problem !== null)
        return apiError(
          'SYS-400',
          problem === 'paid_in_future' ? 'paidAt is in the future' : 'paidAt is before the request',
        );
      Object.assign(refund, {
        status: 'paid',
        paymentMethod: body.method,
        paidAt: paidAt.toISOString(),
        recordedByName: user.name,
      });
      storeRefunds.changed(refund.id);
      return json(refund);
    },
    [
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005b1' },
        signIn: MANAGER,
        params: { refundId: SEEDED.toRecord },
        body: { method: 'cash', paidAt: new Date().toISOString(), note: 'Paid at the desk' },
      },
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005b2' },
        signIn: MANAGER,
        params: { refundId: SEEDED.toRecord },
        body: { method: 'bank_transfer', paidAt: new Date().toISOString() },
      },
      // Not approved yet.
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005b3' },
        signIn: MANAGER,
        params: { refundId: SEEDED.toDecide },
        body: { method: 'cash', paidAt: new Date().toISOString() },
      },
    ],
  ),

  // The exit check log (SD-Exit, EX-06): every check with checker, time, result, weight and notes,
  // newest first; `from`/`to` are instants, `result` one result.
  mock(
    'listExitChecks',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const q = (k: string) => url.searchParams.get(k);
      const instant = (v: string | null) => (v === null ? null : Date.parse(v));
      const from = instant(q('from'));
      const to = instant(q('to'));
      if (Number.isNaN(from) || Number.isNaN(to))
        return apiError('SYS-400', 'from/to is not a date');
      const data =
        getScenario() === 'empty-states'
          ? []
          : exitLog()
              .filter(
                (r) =>
                  scope.includes(r.check.branchId) &&
                  (from === null || Date.parse(r.check.startedAt) >= from) &&
                  (to === null || Date.parse(r.check.startedAt) < to) &&
                  (q('result') === null || r.check.result === q('result')) &&
                  (q('checkerId') === null || r.checkerId === q('checkerId')),
              )
              .map((r) => r.check)
              .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
      return json({ data, nextCursor: null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        query: { from: new Date(Date.now() - 86_400_000).toISOString(), result: 'mismatch' },
      },
      { headers: AS_STORE, signIn: HEAD, query: { checkerId: TOBI.id } },
      { headers: AS_STORE, signIn: MANAGER, query: { from: 'yesterday' } },
      { headers: AS_STORE },
    ],
  ),
  mock(
    'listCheckerSignals',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const data =
        getScenario() === 'empty-states'
          ? []
          : seedCheckerSignals()
              .filter((s) => scope.includes(s.branchId))
              .map((s) => s.signal);
      return json(data);
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
      { headers: AS_STORE },
    ],
  ),

  // Chargebacks (SD-Refunds, PY-09): Skipa answers each one with the evidence.
  mock(
    'listStoreDisputes',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const status = url.searchParams.get('status');
      const data =
        getScenario() === 'empty-states'
          ? []
          : storeRefunds
              .disputes(user.branchIds)
              .filter((d) => status === null || status.split(',').includes(d.status));
      return json({ data, nextCursor: null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'open,evidence_submitted' } },
      { headers: AS_STORE },
    ],
  ),
];

/** A refund in one of the user's branches, or the 404 the API answers (no hint it exists). */
function refundInScope(
  user: typeof STAFF.store | typeof HEAD_OFFICE,
  refundId: string,
): NonNullable<ReturnType<typeof storeRefunds.get>> | Response {
  const entry = storeRefunds.get(refundId);
  if (entry === undefined || !(user.branchIds as readonly string[]).includes(entry.branchId))
    return apiError('SYS-404', 'no refund with this id');
  return entry;
}

async function decide(
  request: Request,
  refundId: string,
  to: 'approved' | 'declined',
): Promise<Response> {
  const user = storeUser();
  if (user instanceof Response) return user;
  const entry = refundInScope(user, refundId);
  if (entry instanceof Response) return entry;
  const { refund } = entry;
  const status = refund.status as Parameters<typeof canDecide>[0];
  if (!canDecide(status, user.role)) {
    if (status === 'awaiting_head_office')
      return apiError('PAY-021', 'above the threshold: head office decides');
    return apiError('SYS-409', `refund is ${refund.status}`);
  }
  if (to === 'declined') {
    const body = await readJson<{ reason?: string }>(request);
    const reason = body?.reason?.trim() ?? '';
    if (reason.length < 5) return apiError('SYS-400', 'a decline needs a reason');
    Object.assign(refund, { status: 'declined', declineReason: reason });
  } else {
    refund.status = 'approved';
  }
  storeRefunds.changed(refund.id);
  return json(refund);
}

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

/** The seeded log, then the checks Chidi's phone recorded in this tab (at Lekki). */
function exitLog(): SeedExitLogRow[] {
  const lekki = BRANCHES[0]?.branch.branchId ?? '';
  const recorded = exitChecks.all().map((c: MockExitCheck): SeedExitLogRow => ({
    checkerId: STAFF.exit.id,
    check: {
      id: c.id,
      branchId: lekki,
      receiptNumber: c.receiptNumber,
      decision: c.decision,
      result: c.result,
      randomCheck: c.randomCheck,
      flagReasons: c.flagReasons.filter((r) => r !== 'random'),
      expectedWeightGrams: c.expectedWeightGrams,
      actualWeightGrams: c.actualWeightGrams,
      notes: c.notes,
      checkerName: STAFF.exit.name,
      startedAt: c.startedAt,
      completedAt: c.completedAt,
      durationMs:
        c.completedAt === null ? null : Date.parse(c.completedAt) - Date.parse(c.startedAt),
    },
  }));
  return [...seedExitLog(), ...recorded];
}
