// Store dashboard (F5, brief §6.3). Who is signed in decides the scope: Bisi Kalu (store manager,
// Lekki Phase 1) or Femi Ogunleye (head office, both Adunni Mart branches and organisation-wide
// alerts), as the API scopes by role and branch (AD §6.3, DM-04).
import { canDecide, paymentRecordProblem, type RefundMethod } from '@skipa/domain/refunds';

import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { storeSales } from '../receipts.ts';
import { bestAnswer } from './support.ts';
import { getScenario } from '../scenarios.ts';
import {
  BRANCHES,
  branchById,
  HEAD_OFFICE,
  OPEN_MISMATCH_ID,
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
  helpChat,
  mismatches,
  storeAlerts,
  storeRefunds,
  storeFaqs,
  storeStaff,
  storeSupport,
  ticketMessages,
  receiptsByOrder,
  type StaffFailure,
  type MockExitCheck,
  type MockTicket,
} from '../state.ts';

const AS_STORE = { 'X-Skipa-Client': 'store/0.0.0' };
const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;

/** The signed-in dashboard user, or the error the API would answer. */
export function storeUser(): typeof STAFF.store | typeof HEAD_OFFICE | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  return auth.storeUser();
}

/** The contract's Alert, with its branch (null for one about the whole store). */
function toAlert(a: StoreAlert) {
  const { id, code, severity, status, title, body, firstSeenAt, linkPath, branchId } = a;
  return {
    id,
    code,
    severity,
    status,
    title,
    body,
    firstSeenAt,
    linkPath: linkPath ?? null,
    branchId,
    branchName: branchId === null ? null : (branchById(branchId)?.branch.branchName ?? null),
  };
}

const secondsAgo = (s: number): string => new Date(Date.now() - s * 1000).toISOString();

/** Today at each Adunni Mart branch (canvas SD-Live: Lekki ₦1,284,600 from 41 receipts). */
/** Today's figures for each branch (Live view; Overview adds them up across every store). */
export const TODAY: Record<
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
  VI: {
    salesKobo: 140_255_000,
    receipts: 37,
    shoppers: 52,
    inStore: 18,
    confirming: 3,
    exitChecks: 30,
    mismatches: 0,
  },
};

/** The branches a request may see: one in scope, or all of the person's (omitted). */
export function scopeOf(
  user: typeof STAFF.store | typeof HEAD_OFFICE,
  branchId: string | null,
): string[] | Response {
  const mine = user.branchIds as readonly string[];
  if (branchId === null) return [...mine];
  if (!mine.includes(branchId)) return apiError('AUTH-005');
  return [branchId];
}

/** Seeded staff the samples use (seed.ts seedStoreStaff). */
const SEEDED_STAFF = {
  tobi: TOBI.id,
  amaka: '0193a1f2-0000-7000-8000-00000000c102',
  yemi: '0193a1f2-0000-7000-8000-00000000c103',
} as const;
const LEKKI = BRANCHES[0]?.branch.branchId ?? '';
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';

/** `StaffRemoval`: an optional reason (at most 500 characters) for the audit log. */
async function removalReason(request: Request): Promise<Response | null> {
  const body = await readJson<{ reason?: unknown }>(request);
  const reason = body?.reason;
  if (reason !== undefined && (typeof reason !== 'string' || reason.length > 500))
    return apiError(
      'SYS-400',
      'reason: at most 500 characters',
      {},
      { field: 'reason', reason: 'length' },
    );
  return null;
}

/** A seeded session's ID (state.ts sessionsOf): the member's ID ends it, then its place. */
const seededSession = (userId: string, n: number) =>
  `0193a1f2-0000-7000-8000-${userId.slice(-8)}${String(n).padStart(4, '0')}`;

function staffError(failure: StaffFailure): Response {
  return failure.code === 'SYS-400'
    ? apiError(
        'SYS-400',
        `${failure.field}: ${failure.reason}`,
        {},
        {
          field: failure.field,
          reason: failure.reason,
        },
      )
    : apiError(failure.code);
}

/** A seeded Adunni Mart FAQ ("What time do you close?", seed.ts seedStoreFaqs). */
const SEEDED_FAQ = '0193a1f2-9999-7000-8000-000000000012';

/** The signed-in dashboard user when they may change FAQs (faqs.update: head office). */
function faqEditor(): typeof HEAD_OFFICE | Response {
  const user = storeUser();
  if (user instanceof Response) return user;
  if (user.role !== 'head_office_admin')
    return apiError('AUTH-005', 'missing permission faqs.update');
  return user;
}

async function saveFaq(request: Request, id: string | null): Promise<Response> {
  const user = faqEditor();
  if (user instanceof Response) return user;
  const body = await readJson<{
    question?: string;
    answer?: string;
    keywords?: string[];
    screens?: string[];
    orderStates?: string[];
    offerSupport?: boolean;
    active?: boolean;
    topic?: 'payment' | 'refund' | 'wrong_price' | 'exit' | 'app' | 'account' | 'other' | null;
    branchAnswers?: { branchId?: unknown; answer?: unknown }[];
  }>(request);
  if (body?.question === undefined || body.answer === undefined)
    return apiError('SYS-400', 'question and answer are required');
  const saved = storeFaqs.save(user.organisationId, id, {
    ...body,
    question: body.question,
    answer: body.answer,
  });
  if (saved === 'not-found') return apiError('SYS-404', 'no such FAQ');
  if ('field' in saved)
    return apiError(
      'SYS-400',
      saved.field === 'branchAnswers'
        ? 'branchAnswers: each branch once, one of the store’s own, with 3–2,000 characters'
        : `${saved.field} is too short or too long`,
      {},
      { field: saved.field },
    );
  return json(saved, id === null ? 201 : 200);
}

const ALERT_STATUSES = new Set(['open', 'acknowledged', 'resolved']);

const TICKET_STATUSES = new Set(['new', 'in_progress', 'waiting_for_shopper', 'resolved']);

/** Seeded inbox tickets the samples use (seed.ts seedStoreTickets). */
const SEEDED_TICKETS = {
  lekkiNew: '0193a1f2-0000-7000-8000-0000000a7001',
  ikejaLate: '0193a1f2-0000-7000-8000-0000000a7002',
} as const;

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
      // One branch: that branch's alerts and the store-wide ones (head office sees those).
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const orgWide = user.role === 'head_office_admin';
      const data =
        getScenario() === 'empty-states'
          ? []
          : storeAlerts
              .list(scope)
              .filter((a) => (a.branchId !== null || orgWide) && wanted.includes(a.status))
              .map(toAlert);
      return json({ data, nextCursor: null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'open,acknowledged' } },
      { headers: AS_STORE, signIn: HEAD, query: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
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
        // The same weekday last week up to this time (canvas: "12% more than last Saturday").
        sameDayLastWeek: {
          salesKobo: none ? 0 : Math.round(sum('salesKobo') / 1.12),
          receipts: none ? 0 : Math.round(sum('receipts') / 1.1),
          shoppers: none ? 0 : Math.round(sum('shoppers') * 1.05),
        },
        branches: seeds.map((b) => {
          const today = TODAY[b.code];
          const off = branchSwitch.info(b.branch.branchId);
          const fig = (k: keyof (typeof TODAY)[string]) => (none ? 0 : (today?.[k] ?? 0));
          return {
            id: b.branch.branchId,
            name: b.branch.branchName,
            code: b.code,
            skipaStatus: off === null ? ('on' as const) : ('off' as const),
            switchedOffAt: off?.at ?? null,
            switchedOffByName: off?.by ?? null,
            switchedOffReason: off?.reason ?? null,
            shoppersInStore: fig('inStore'),
            salesKobo: fig('salesKobo'),
            receipts: fig('receipts'),
            mismatches: fig('mismatches'),
            // Ikeja's POS sync is the one failing (canvas SD-Live, all branches).
            posSync: b.code === 'IK' ? ('failing' as const) : ('ok' as const),
            openAlerts: storeAlerts
              .list([b.branch.branchId])
              .filter((a) => a.status === 'open' && a.branchId === b.branch.branchId).length,
            lastSwitch: branchSwitch.last(b.branch.branchId),
            // Canvas SD-Settings: "Last 7 days at Lekki: 37 of 729 (5.1%)"; Ikeja runs 10%.
            randomChecks7d: none
              ? { checked: 0, baskets: 0 }
              : b.code === 'IK'
                ? { checked: 29, baskets: 288 }
                : { checked: 37, baskets: 729 },
          };
        }),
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
          : storeRefunds
              .list(scope)
              .filter((r) => wanted === null || wanted.includes(r.status))
              .map(toStoreRefund);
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
      return json(toStoreRefund(refund));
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
      const result = q('result');
      const needle = (q('q') ?? '').trim().toLowerCase();
      const found = logBetween(scope, from, to)
        .filter(
          (r) =>
            (result === null || (r.check.result ?? 'open') === result) &&
            (q('checkerId') === null || r.checkerId === q('checkerId')) &&
            (needle === '' ||
              (r.check.receiptNumber ?? '').toLowerCase().includes(needle) ||
              r.check.checkerName.toLowerCase().includes(needle)),
        )
        .map(toStoreExitCheck)
        .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
      // The cursor is the last check sent (opaque to the apps).
      const start = q('cursor') === null ? 0 : found.findIndex((c) => c.id === q('cursor')) + 1;
      const data = found.slice(start, start + Number(q('limit') ?? 50));
      const more = start + data.length < found.length;
      return json({ data, nextCursor: more ? (data.at(-1)?.id ?? null) : null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        query: { from: new Date(Date.now() - 86_400_000).toISOString(), result: 'mismatch' },
      },
      { headers: AS_STORE, signIn: HEAD, query: { checkerId: TOBI.id, limit: '2' } },
      { headers: AS_STORE, signIn: MANAGER, query: { result: 'open', q: 'lk-04' } },
      { headers: AS_STORE, signIn: MANAGER, query: { from: 'yesterday' } },
      { headers: AS_STORE },
    ],
  ),
  // The figures above the log, over every check in the period (never only the loaded pages).
  mock(
    'getExitLogSummary',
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
      const found = logBetween(scope, from, to);
      const names = new Map(found.map((r) => [r.checkerId, r.check.checkerName]));
      return json({
        total: exitLogFigures(found),
        checkers: [...names]
          .map(([id, name]) => ({
            id,
            name,
            figures: exitLogFigures(found.filter((r) => r.checkerId === id)),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        fastestFlagged: found
          .filter(
            (r) =>
              r.checkerId === q('checkerId') &&
              r.check.decision === 'flagged' &&
              r.check.durationMs !== null,
          )
          .sort((a, b) => (a.check.durationMs ?? 0) - (b.check.durationMs ?? 0))
          .slice(0, 5)
          .map(toStoreExitCheck),
      });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { checkerId: TOBI.id } },
      { headers: AS_STORE, signIn: MANAGER, query: { from: 'yesterday' } },
      { headers: AS_STORE },
    ],
  ),
  // EX-06: a manager (their branches) or head office marks a mismatch resolved, once, with what
  // was done; its EXIT-006 alert leaves Needs action.
  mock(
    'resolveExitMismatch',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const note = (await readJson<{ note?: string }>(request))?.note?.trim() ?? '';
      if (note.length < 3 || note.length > 500)
        return apiError('SYS-400', 'note must be 3–500 characters');
      const row = exitLog().find((r) => r.check.id === params.checkId);
      if (row === undefined || !user.branchIds.some((id) => id === row.check.branchId))
        return apiError('SYS-404', 'no exit check with this id');
      if (row.check.result !== 'mismatch')
        return apiError('SYS-409', 'only a mismatch can be resolved');
      if (!mismatches.resolve(row.check.id, row.check.branchId, user.name, note))
        return apiError('SYS-409', 'this mismatch is already resolved');
      return json(toStoreExitCheck(row));
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { checkId: OPEN_MISMATCH_ID },
        body: { note: 'Paid for the second bottle at till 2' },
      },
      // Already resolved by the sample before it.
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { checkId: OPEN_MISMATCH_ID },
        body: { note: 'Refund offered at the till' },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { checkId: '0193a1f2-0000-7000-8000-0000000ec001' },
        body: { note: 'Not a mismatch' },
      },
      { headers: AS_STORE, params: { checkId: OPEN_MISMATCH_ID }, body: { note: 'Signed out' } },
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

  // Support inbox (SD-Support, HP-08–13): tickets in the person's branches with the HP-08 snapshot.
  // `status` is a comma list; `late=true` keeps those past the first-reply target.
  mock(
    'listInbox',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const status = url.searchParams.get('status');
      const wanted = status === null || status === '' ? null : status.split(',');
      if (wanted?.some((s) => !TICKET_STATUSES.has(s)))
        return apiError('SYS-400', 'unknown status');
      const late = url.searchParams.get('late') === 'true';
      const now = Date.now();
      const data =
        getScenario() === 'empty-states'
          ? []
          : storeSupport
              .list(scope)
              .filter((t) => wanted === null || wanted.includes(t.status))
              .filter((t) => !late || isLate(t.id, now))
              .map(toStoreTicket);
      return json({ data, nextCursor: null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'new,in_progress', late: 'true' } },
      { headers: AS_STORE, signIn: MANAGER, query: { status: 'closed' } },
      { headers: AS_STORE },
    ],
  ),
  mock(
    'getInboxTicket',
    ({ params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const found = ticketInScope(user, params.ticketId ?? '');
      return found instanceof Response ? found : json(toStoreTicket(found));
    },
    [
      { headers: AS_STORE, signIn: MANAGER, params: { ticketId: SEEDED_TICKETS.lekkiNew } },
      // Ikeja's ticket is not the manager's.
      { headers: AS_STORE, signIn: MANAGER, params: { ticketId: SEEDED_TICKETS.ikejaLate } },
    ],
  ),
  mock(
    'updateTicket',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const found = ticketInScope(user, params.ticketId ?? '');
      if (found instanceof Response) return found;
      const body = await readJson<{ status?: MockTicket['status'] }>(request);
      if (body?.status === undefined || body.status === 'new' || !TICKET_STATUSES.has(body.status))
        return apiError('SYS-400', 'status must be in_progress, waiting_for_shopper or resolved');
      const ticket = storeSupport.setStatus(found.id, body.status);
      return ticket === undefined ? apiError('SYS-404') : json(toStoreTicket(ticket));
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { ticketId: SEEDED_TICKETS.lekkiNew },
        body: { status: 'resolved' },
      },
    ],
  ),
  mock(
    'escalateTicket',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const found = ticketInScope(user, params.ticketId ?? '');
      if (found instanceof Response) return found;
      // Optional: what went wrong and a note for Skipa (both go into the internal note).
      const body = await readJson<{ reason?: string; note?: string }>(request);
      const ticket = storeSupport.escalate(found.id, user.name, {
        reason: body?.reason?.trim() ?? '',
        note: body?.note?.trim() ?? '',
      });
      return ticket === undefined ? apiError('SYS-404') : json(toStoreTicket(ticket));
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { ticketId: SEEDED_TICKETS.ikejaLate } },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { ticketId: SEEDED_TICKETS.ikejaLate },
        body: { reason: 'Receipt issued, but exit says not paid', note: 'Paystack shows paid.' },
      },
    ],
  ),
  // A whole-order refund the store starts (from a ticket, HP-11): approved by asking, within the
  // person's limit.
  mock(
    'createStoreRefund',
    async ({ request }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const body = await readJson<{ orderId?: string; reason?: string; note?: string }>(request);
      if (body?.orderId === undefined || body.reason === undefined)
        return apiError('SYS-400', 'orderId and reason are required');
      const order = orderForRefund(body.orderId);
      if (order === undefined || !(user.branchIds as readonly string[]).includes(order.branchId))
        return apiError('SYS-404', 'no such order');
      const refund = storeRefunds.create({
        headOffice: user.role === 'head_office_admin',
        orderId: body.orderId,
        branchId: order.branchId,
        receiptNumber: order.receiptNumber,
        amountKobo: order.totalKobo,
        reason: body.reason,
        note: body.note?.trim() === '' ? null : (body.note?.trim() ?? null),
      });
      if (refund === 'exists') return apiError('PAY-020', 'this order already has a refund');
      return json(refund, 201);
    },
    [
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005c1' },
        signIn: MANAGER,
        body: { orderId: '0193a1f2-0000-7000-8000-0000000a9004', reason: 'wrong_price' },
      },
      // LK-04818 already has one.
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005c2' },
        signIn: MANAGER,
        body: { orderId: '0193a1f2-0000-7000-8000-00000000e001', reason: 'charged_twice' },
      },
    ],
  ),

  // Chargebacks (SD-Refunds, PY-09): Skipa answers each one with the evidence.
  mock(
    'listStoreDisputes',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const status = url.searchParams.get('status');
      const data =
        getScenario() === 'empty-states'
          ? []
          : storeRefunds
              .disputes(scope)
              .filter((d) => status === null || status.split(',').includes(d.status))
              .map((d) => {
                const branchId = storeRefunds.disputeBranch(d.id);
                const branch = branchById(branchId)?.branch;
                return {
                  ...d,
                  organisationId: branch?.organisationId ?? '',
                  storeName: branch?.storeName ?? '',
                  branchId,
                  branchName: branch?.branchName ?? '',
                };
              });
      return json({ data, nextCursor: null });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { status: 'open,evidence_submitted' } },
      { headers: AS_STORE, signIn: HEAD, query: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
      { headers: AS_STORE },
    ],
  ),

  // Staff and roles (SD-Staff, RB-01, RB-03, RB-04): the API's rules, in state.ts storeStaff.
  mock(
    'listStaff',
    () => {
      const user = storeUser();
      if (user instanceof Response) return user;
      return json(getScenario() === 'empty-states' ? [] : storeStaff.list(user));
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD },
      { headers: AS_STORE },
    ],
  ),
  mock(
    'inviteStaff',
    async ({ request }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const body = await readJson<{
        name?: string;
        email?: string;
        role?: 'exit_checker' | 'store_manager' | 'head_office_admin';
        branchIds?: string[];
      }>(request);
      if (
        body?.name === undefined ||
        body.email === undefined ||
        body.role === undefined ||
        body.branchIds === undefined
      )
        return apiError('SYS-400', 'name, email, role and branchIds are required');
      const member = storeStaff.invite(user, {
        name: body.name,
        email: body.email,
        role: body.role,
        branchIds: body.branchIds,
      });
      return 'code' in member ? staffError(member) : json(member, 201);
    },
    [
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005d1' },
        signIn: MANAGER,
        body: {
          name: 'Ngozi Bello',
          email: 'ngozi.b@adunnimart.example',
          role: 'exit_checker',
          branchIds: [LEKKI],
        },
      },
      // Amaka already has a pending invite.
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005d2' },
        signIn: MANAGER,
        body: {
          name: 'Amaka Eze',
          email: 'amaka.e@adunnimart.example',
          role: 'exit_checker',
          branchIds: [LEKKI],
        },
      },
      // A manager cannot invite head office.
      {
        headers: { ...AS_STORE, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000005d3' },
        signIn: MANAGER,
        body: {
          name: 'Kemi Ade',
          email: 'kemi.a@adunnimart.example',
          role: 'head_office_admin',
          branchIds: [],
        },
      },
    ],
  ),
  mock(
    'resendInvite',
    ({ params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const failed = storeStaff.resend(user, params.userId ?? '');
      return failed === null ? empty(204) : staffError(failed);
    },
    [
      { headers: AS_STORE, signIn: MANAGER, params: { userId: SEEDED_STAFF.amaka } },
      { headers: AS_STORE, signIn: MANAGER, params: { userId: SEEDED_STAFF.tobi } },
    ],
  ),
  mock(
    'cancelInvite',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const bad = await removalReason(request);
      if (bad !== null) return bad;
      const failed = storeStaff.cancel(user, params.userId ?? '');
      return failed === null ? empty(204) : staffError(failed);
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { userId: SEEDED_STAFF.amaka },
        body: { reason: 'Invited by mistake' },
      },
      // Yemi works at Ikeja: not the Lekki manager's.
      { headers: AS_STORE, signIn: MANAGER, params: { userId: SEEDED_STAFF.yemi } },
    ],
  ),
  mock(
    'updateStaff',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const body = await readJson<{
        status?: 'active' | 'suspended';
        role?: 'exit_checker' | 'store_manager' | 'head_office_admin';
        branchIds?: string[];
        reason?: string;
      }>(request);
      if (body?.reason === undefined) return apiError('SYS-400', 'reason is required');
      const member = storeStaff.update(user, params.userId ?? '', {
        reason: body.reason,
        ...(body.status === undefined ? {} : { status: body.status }),
        ...(body.role === undefined ? {} : { role: body.role }),
        ...(body.branchIds === undefined ? {} : { branchIds: body.branchIds }),
      });
      return 'code' in member ? staffError(member) : json(member);
    },
    [
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { userId: SEEDED_STAFF.tobi },
        body: { status: 'suspended', reason: 'Under review: unusual exit pattern' },
      },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { userId: SEEDED_STAFF.yemi },
        body: { role: 'store_manager', branchIds: [LEKKI, IKEJA], reason: 'Promoted' },
      },
      // Nobody changes their own access.
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { userId: STAFF.store.id },
        body: { status: 'suspended', reason: 'Testing' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { userId: SEEDED_STAFF.tobi },
        body: { status: 'suspended', reason: ' ' },
      },
    ],
  ),
  mock(
    'removeStaff',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const bad = await removalReason(request);
      if (bad !== null) return bad;
      const failed = storeStaff.remove(user, params.userId ?? '');
      return failed === null ? empty(204) : staffError(failed);
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { userId: SEEDED_STAFF.yemi } },
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { userId: SEEDED_STAFF.yemi },
        body: { reason: 'Left the company in November' },
      },
      { headers: AS_STORE, signIn: MANAGER, params: { userId: STAFF.store.id } },
    ],
  ),

  // A person's signed-in devices (SD-Staff "Sessions"), and signing one out without suspending
  // them: revoked as ended_by_manager, audited as staff.session.end.
  mock(
    'listStaffSessions',
    ({ params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const list = storeStaff.sessions(user, params.userId ?? '');
      return 'code' in list ? staffError(list) : json(list);
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { userId: STAFF.store.id } },
      { headers: AS_STORE, signIn: MANAGER, params: { userId: SEEDED_STAFF.tobi } },
      // Yemi works at Ikeja: not the Lekki manager's.
      { headers: AS_STORE, signIn: MANAGER, params: { userId: SEEDED_STAFF.yemi } },
    ],
  ),
  mock(
    'endStaffSession',
    async ({ request, params }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const bad = await removalReason(request);
      if (bad !== null) return bad;
      const failed = storeStaff.endSession(user, params.userId ?? '', params.sessionId ?? '');
      return failed === null ? empty(204) : staffError(failed);
    },
    [
      {
        headers: AS_STORE,
        signIn: HEAD,
        params: { userId: STAFF.store.id, sessionId: seededSession(STAFF.store.id, 1) },
        body: { reason: 'Phone lost' },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { userId: SEEDED_STAFF.tobi, sessionId: seededSession(SEEDED_STAFF.tobi, 0) },
      },
      {
        headers: AS_STORE,
        signIn: MANAGER,
        params: { userId: SEEDED_STAFF.tobi, sessionId: seededSession(SEEDED_STAFF.yemi, 0) },
      },
    ],
  ),

  // Store FAQs (SD-FAQs, HP-02): the organisation's answers for the help chat. Everyone in the
  // dashboard reads them; only head office (faqs.update) changes them.
  mock(
    'listStoreFaqs',
    () => {
      const user = storeUser();
      if (user instanceof Response) return user;
      return json(getScenario() === 'empty-states' ? [] : storeFaqs.list(user.organisationId));
    },
    [{ headers: AS_STORE, signIn: MANAGER }, { headers: AS_STORE }],
  ),
  mock('createStoreFaq', async ({ request }) => saveFaq(request, null), [
    {
      headers: AS_STORE,
      signIn: HEAD,
      body: { question: 'Is there parking?', answer: 'Yes, free parking at the front.' },
    },
    { headers: AS_STORE, signIn: HEAD, body: { question: 'Hi', answer: 'Too short a question.' } },
    { headers: AS_STORE, signIn: MANAGER, body: { question: 'Is there parking?', answer: 'Yes.' } },
  ]),
  mock('updateStoreFaq', async ({ request, params }) => saveFaq(request, params.faqId ?? ''), [
    {
      headers: AS_STORE,
      signIn: HEAD,
      params: { faqId: SEEDED_FAQ },
      body: {
        question: 'What time do you close?',
        answer: 'Lekki Phase 1 closes at 21:00.',
        keywords: ['Opening hours', 'opening hours '],
        screens: ['scan'],
        active: true,
      },
    },
    {
      headers: AS_STORE,
      signIn: HEAD,
      params: { faqId: SEEDED_FAQ },
      body: {
        question: 'What time do you close?',
        answer: 'Lekki Phase 1 closes at 21:00.',
        branchAnswers: [{ branchId: IKEJA, answer: 'Ikeja GRA closes at 20:00.' }],
      },
    },
    {
      headers: AS_STORE,
      signIn: HEAD,
      params: { faqId: SEEDED_FAQ },
      body: {
        question: 'What time do you close?',
        answer: 'Lekki Phase 1 closes at 21:00.',
        branchAnswers: [
          { branchId: IKEJA, answer: 'Ikeja GRA closes at 20:00.' },
          { branchId: IKEJA, answer: 'Twice.' },
        ],
      },
    },
    {
      headers: AS_STORE,
      signIn: HEAD,
      params: { faqId: '0193a1f2-9999-7000-8000-0000000000ff' },
      body: { question: 'Gone?', answer: 'This one does not exist.' },
    },
  ]),
  // The questions the help chat couldn't answer (gap 25): grouped, most asked first, top 50;
  // 7 days by default and 30 at most, in the user's branches (or the one asked for).
  mock(
    'listUnmatchedQuestions',
    ({ url }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const scope = scopeOf(user, url.searchParams.get('branchId'));
      if (scope instanceof Response) return scope;
      const floor = Date.now() - 30 * 86_400_000;
      const asked = url.searchParams.get('from');
      const fromMs =
        asked === null ? Date.now() - 7 * 86_400_000 : Date.parse(`${asked}T00:00:00+01:00`);
      if (Number.isNaN(fromMs)) return apiError('SYS-400', 'from: a date (YYYY-MM-DD)');
      const from = new Date(Math.max(fromMs, floor));
      return json({
        from: from.toISOString(),
        data:
          getScenario() === 'empty-states'
            ? []
            : helpChat.unmatched(user.organisationId, scope, from),
      });
    },
    [
      { headers: AS_STORE, signIn: MANAGER },
      { headers: AS_STORE, signIn: HEAD, query: { from: '2026-11-01' } },
      { headers: AS_STORE, signIn: HEAD, query: { branchId: IKEJA } },
      { headers: AS_STORE, signIn: MANAGER, query: { branchId: IKEJA } },
    ],
  ),
  // "Test the help chat" (gap 27): the answer a shopper would get, with nothing stored.
  mock(
    'testFaqMatch',
    async ({ request }) => {
      const user = storeUser();
      if (user instanceof Response) return user;
      const body = await readJson<{ query?: unknown }>(request);
      const query = typeof body?.query === 'string' ? body.query.trim() : '';
      if (query === '' || query.length > 300)
        return apiError('SYS-400', 'query: 1–300 characters', {}, { field: 'query' });
      const best = bestAnswer(query, { organisationId: user.organisationId, branchId: null });
      return json(
        best === null
          ? {
              matched: false,
              faqId: null,
              answer: null,
              confidence: 0.2,
              offerSupport: true,
              questionId: null,
            }
          : {
              matched: true,
              faqId: best.faqId,
              answer: best.answer,
              confidence: best.confidence,
              offerSupport: best.offerSupport,
              questionId: null,
            },
      );
    },
    [
      { headers: AS_STORE, signIn: MANAGER, body: { query: 'Where do I return something?' } },
      { headers: AS_STORE, signIn: HEAD, body: { query: 'Is there parking?' } },
      { headers: AS_STORE, signIn: HEAD, body: { query: '' } },
    ],
  ),
  mock(
    'deleteStoreFaq',
    ({ params }) => {
      const user = faqEditor();
      if (user instanceof Response) return user;
      return storeFaqs.remove(user.organisationId, params.faqId ?? '')
        ? empty(204)
        : apiError('SYS-404', 'no such FAQ');
    },
    [
      { headers: AS_STORE, signIn: HEAD, params: { faqId: SEEDED_FAQ } },
      { headers: AS_STORE, signIn: MANAGER, params: { faqId: SEEDED_FAQ } },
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

type StoreRefund = ReturnType<typeof storeRefunds.list>[number] & {
  approvedAt?: string | null;
  shopperLabel?: string;
  findings?: { successfulCharges: number; exitResult: string | null };
};

/**
 * A refund as store staff see it (batch 2): its branch, when it was approved, the shopper's store
 * label and what Skipa found (Paystack charges that succeeded, the latest exit result).
 */
export function toStoreRefund(r: StoreRefund) {
  const branchId = storeRefunds.get(r.id)?.branchId ?? '';
  return {
    ...r,
    branchId,
    branchName: branchById(branchId)?.branch.branchName ?? '',
    approvedAt: r.approvedAt ?? null,
    shopperLabel: r.shopperLabel ?? 'Guest',
    findings: r.findings ?? { successfulCharges: 1, exitResult: null },
  };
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
    Object.assign(refund, { status: 'approved', approvedAt: new Date().toISOString() });
  }
  storeRefunds.changed(refund.id);
  return json(toStoreRefund(refund));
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

/**
 * A check as the log lists it (batch 2): the checker's ID and when the receipt was paid, a couple
 * of minutes before the shopper reached the exit (no receipt, no payment).
 */
function toStoreExitCheck(r: SeedExitLogRow) {
  const { check } = r;
  const resolved = mismatches.resolution(check.id);
  const seconds = 95 + ((parseInt(check.id.slice(-3), 16) * 37) % 180);
  return {
    ...check,
    checkerId: r.checkerId,
    paidAt:
      check.receiptNumber === null
        ? null
        : new Date(Date.parse(check.startedAt) - seconds * 1000).toISOString(),
    mismatchResolvedAt: resolved?.at ?? null,
    mismatchResolvedByName: resolved?.byName ?? null,
    mismatchResolution: resolved?.note ?? null,
  };
}

/** The seeded log, then the checks Chidi's phone recorded in this tab (at Lekki). */
export function exitLog(): SeedExitLogRow[] {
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

/** The checks at these branches between two instants (either may be open). */
function logBetween(
  branchIds: readonly string[],
  from: number | null,
  to: number | null,
): SeedExitLogRow[] {
  if (getScenario() === 'empty-states') return [];
  return exitLog().filter((r) => {
    const at = Date.parse(r.check.startedAt);
    return (
      branchIds.includes(r.check.branchId) &&
      (from === null || at >= from) &&
      (to === null || at < to)
    );
  });
}

function middle(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid];
  if (upper === undefined) return null;
  return Math.round(sorted.length % 2 === 1 ? upper : ((sorted[mid - 1] ?? upper) + upper) / 2);
}

/** ExitLogFigures, as the API counts them (modules/exit/repo.ts logFigures). */
function exitLogFigures(rows: readonly SeedExitLogRow[]) {
  const checks = rows.map(toStoreExitCheck);
  const flagged = checks.filter((c) => c.decision === 'flagged');
  const of = (result: string, among = checks) =>
    among.filter((c) => (c.result ?? 'open') === result).length;
  const decided = of('match', flagged) + of('mismatch', flagged);
  return {
    checks: checks.length,
    flagged: flagged.length,
    byResult: {
      clear: of('clear'),
      match: of('match'),
      mismatch: of('mismatch'),
      invalid: of('invalid'),
      abandoned: of('abandoned'),
      open: of('open'),
    },
    mismatchRateBps:
      decided === 0 ? null : Math.round((of('mismatch', flagged) / decided) * 10_000),
    medianFlaggedCheckSeconds: middle(
      flagged.flatMap((c) => (c.durationMs === null ? [] : [c.durationMs / 1000])),
    ),
    medianPaymentToCheckSeconds: middle(
      checks.flatMap((c) =>
        c.paidAt === null ? [] : [(Date.parse(c.startedAt) - Date.parse(c.paidAt)) / 1000],
      ),
    ),
  };
}

/** For tests: a colleague marks this receipt's mismatch resolved from another screen. */
export function resolvesMismatch(receiptNumber: string, byName: string, note: string): void {
  const row = exitLog().find(
    (r) => r.check.receiptNumber === receiptNumber && r.check.result === 'mismatch',
  );
  if (row !== undefined) mismatches.resolve(row.check.id, row.check.branchId, byName, note);
}

/** HP-12: no first reply by the due time, and not resolved. */
function isLate(ticketId: string, now: number): boolean {
  const found = storeSupport.get(ticketId);
  if (found === undefined) return false;
  const { ticket, meta } = found;
  return (
    ticket.status !== 'resolved' &&
    meta.firstRepliedAt === null &&
    Date.parse(meta.firstReplyDueAt) < now
  );
}

/** The store's view of a ticket: the contract's fields plus the HP-08 snapshot and target. */
export function toStoreTicket(t: MockTicket) {
  const meta = storeSupport.get(t.id)?.meta;
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    status: t.status,
    category: t.category,
    branchId: t.branchId,
    storeName: t.storeName,
    orderId: t.orderId,
    ...(meta === undefined ? {} : { context: meta.context, firstReplyDueAt: meta.firstReplyDueAt }),
    lastMessageAt: t.lastMessageAt,
    unreadForShopper: t.unreadForShopper,
    createdAt: t.createdAt,
    resolvedAt: t.resolvedAt,
    rating: t.rating,
    // Batch 2: what it's about, the latest message, the first reply and escalations, and the
    // shopper as the store may see them.
    ...ticketSummary(t.id),
    firstRepliedAt: meta?.firstRepliedAt ?? null,
    escalatedAt: meta?.escalatedAt ?? null,
    escalatedToHeadOfficeAt: null,
    shopperLabel: SHOPPER_LABELS[t.ticketNumber] ?? 'Guest',
  };
}

/** Store labels for the seeded tickets (canvas SD-Support); any other shopper shows as Guest. */
const SHOPPER_LABELS: Record<string, string> = {
  'T-LK-1049': 'Ngozi A.',
  'T-IK-1047': 'Shopper · 816 *** 2201',
  'T-LK-1046': 'Halima S.',
  'T-LK-1043': 'Shopper · 802 *** 1093',
  'T-LK-1038': 'Kemi O.',
};

/** The first shopper message (80 characters) and the latest message seen by the shopper (120). */
function ticketSummary(id: string): { subject: string; lastMessagePreview: string | null } {
  const list = (ticketMessages(id) ?? []).filter((m) => m.internalNote !== true);
  const first = list.find((m) => m.authorType === 'shopper');
  const last = list.at(-1);
  return {
    subject: (first?.body ?? '').slice(0, 80),
    lastMessagePreview: last === undefined ? null : last.body.slice(0, 120),
  };
}

function ticketInScope(
  user: typeof STAFF.store | typeof HEAD_OFFICE,
  ticketId: string,
): MockTicket | Response {
  const found = storeSupport.get(ticketId);
  if (found === undefined || !(user.branchIds as readonly string[]).includes(found.ticket.branchId))
    return apiError('SYS-404', 'no ticket with this id');
  return found.ticket;
}

/** An order the store may refund: a receipt from this tab, or one a seeded ticket is about. */
function orderForRefund(
  orderId: string,
): { branchId: string; receiptNumber: string; totalKobo: number } | undefined {
  const receipt = receiptsByOrder(orderId);
  if (receipt !== undefined) return receipt;
  // A sale on the receipts screen (receipts.ts).
  const sale = storeSales.all().find((x) => x.orderId === orderId);
  if (sale !== undefined)
    return {
      branchId: sale.branchId,
      receiptNumber: sale.receiptNumber,
      totalKobo: sale.totalKobo,
    };
  for (const t of storeSupport.list(BRANCHES.map((b) => b.branch.branchId))) {
    if (t.orderId !== orderId) continue;
    const order = storeSupport.get(t.id)?.meta.context.order as
      { receiptNumber?: string | null; totalKobo?: number } | null | undefined;
    if (typeof order?.receiptNumber === 'string' && typeof order.totalKobo === 'number')
      return {
        branchId: t.branchId,
        receiptNumber: order.receiptNumber,
        totalKobo: order.totalKobo,
      };
  }
  return undefined;
}
