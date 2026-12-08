// Super admin · Refunds and disputes, Reconciliation, Billing (Admin-A07: PY-09, 11.1, PO-07, SA-08,
// 8.4), as apps/api disputes/routes.ts and recon/routes.ts answer them.
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import {
  addReserveEntry,
  billingMonth,
  dateParam,
  monthParam,
  BODES,
  platformDisputes,
  platformReconDay,
  platformReconItems,
  platformRefunds,
  receivables,
  recordReceivablePayment,
  runPlatformRecon,
  reserveSummary,
  resubmitEvidence,
} from '../money.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, ORG } from '../seed.ts';
import { storeRefunds } from '../state.ts';
import { adminGate } from './admin.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};
const KEYED = (key: string) => ({
  ...ADMIN,
  headers: { ...ADMIN.headers, 'Idempotency-Key': key },
});

const MISSING = '0193a1f2-0000-7000-8000-0000000fffff';
const HARBOUR_OPEN = '0193a1f2-d1d1-7000-8000-000000000001';
const BODES_LOST = '0193a1f2-d1d1-7000-8000-000000000004';

/** Adunni Mart's chargebacks, as its store dashboard has them (shared state). */
const storeDisputes = () =>
  storeRefunds.disputes(
    BRANCHES.filter((b) => b.branch.organisationId === ORG.adunni).map((b) => b.branch.branchId),
  );

const empty = () => getScenario() === 'empty-states';

/** Adunni Mart's refunds, as its store dashboard has them (shared state), with their branch. */
const storeRefundList = () =>
  BRANCHES.filter((b) => b.branch.organisationId === ORG.adunni).flatMap((b) =>
    storeRefunds.list([b.branch.branchId]).map((r) => ({ ...r, branchId: b.branch.branchId })),
  );

const param = (url: URL, name: string): string | null => {
  const v = url.searchParams.get(name);
  return v === null || v === '' ? null : v;
};

export const adminMoneyMocks: MockDefinition[] = [
  mock(
    'listDisputes',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      if (empty()) return json({ data: [], nextCursor: null });
      const page = platformDisputes(storeDisputes(), {
        status: url.searchParams.get('status'),
        cursor: url.searchParams.get('cursor'),
      });
      if (page === 'bad-status')
        return apiError('SYS-400', 'unknown status', {}, { field: 'status' });
      if (page === 'bad-cursor')
        return apiError('SYS-400', 'invalid cursor', {}, { field: 'cursor' });
      return json(page);
    },
    [
      ADMIN,
      { ...ADMIN, query: { status: 'open' } },
      { ...ADMIN, query: { status: 'won,lost,accepted' } },
      { ...ADMIN, query: { status: 'closed' } },
      { ...ADMIN, query: { cursor: 'nope' } },
    ],
  ),

  mock(
    'resubmitEvidence',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const disputeId = params.disputeId ?? '';
      const result = resubmitEvidence(
        disputeId,
        storeDisputes().find((d) => d.id === disputeId),
      );
      if (result === 'not-found') return apiError('SYS-404', 'no such dispute');
      if (result === 'conflict')
        return apiError('SYS-409', 'evidence cannot be sent for this dispute');
      return json(result, 202);
    },
    [
      { ...KEYED('6f1c0a52-8a3e-4f43-9a71-6d2b0b1e0001'), params: { disputeId: HARBOUR_OPEN } },
      { ...KEYED('6f1c0a52-8a3e-4f43-9a71-6d2b0b1e0002'), params: { disputeId: BODES_LOST } },
      { ...KEYED('6f1c0a52-8a3e-4f43-9a71-6d2b0b1e0003'), params: { disputeId: MISSING } },
    ],
  ),

  mock('getReserve', ({ request }) => adminGate(request) ?? json(reserveSummary()), [ADMIN]),

  mock(
    'addReserveEntry',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ entryType?: unknown; amountKobo?: unknown; note?: unknown }>(
        request,
      );
      const problem = addReserveEntry(body ?? {});
      if (problem !== null)
        return apiError('SYS-400', problem.message, {}, { field: problem.field });
      return json(reserveSummary(), 201);
    },
    [
      {
        ...ADMIN,
        body: { entryType: 'top_up', amountKobo: 20_000_000, note: 'Monthly top-up from ops' },
      },
      {
        ...ADMIN,
        body: { entryType: 'adjustment', amountKobo: -50_000, note: 'Bank charge on top-up' },
      },
      { ...ADMIN, body: { entryType: 'top_up', amountKobo: -100, note: 'Wrong sign here' } },
      { ...ADMIN, body: { entryType: 'top_up', amountKobo: 100, note: 'no' } },
    ],
  ),

  mock(
    'listReceivables',
    ({ request }) => adminGate(request) ?? json(empty() ? [] : receivables()),
    [ADMIN],
  ),

  mock(
    'listPlatformRecon',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const date = dateParam(url.searchParams.get('date'));
      if (date === undefined)
        return apiError('SYS-400', 'date is like 2026-11-22', {}, { field: 'date' });
      return json(empty() ? [] : platformReconDay(date));
    },
    [ADMIN, { ...ADMIN, query: { date: '2026-02-30' } }],
  ),

  mock(
    'listBilling',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const month = monthParam(url.searchParams.get('month'));
      if (month === undefined)
        return apiError('SYS-400', 'month is like 2026-11', {}, { field: 'month' });
      return json(empty() ? [] : billingMonth(month));
    },
    [ADMIN, { ...ADMIN, query: { month: '2026-13' } }],
  ),

  mock(
    'listAdminRefunds',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      if (empty()) return json({ data: [], nextCursor: null });
      const liability = param(url, 'liability');
      if (liability !== null && liability !== 'store' && liability !== 'skipa')
        return apiError('SYS-400', 'liability is store or skipa', {}, { field: 'liability' });
      const page = platformRefunds(storeRefundList(), {
        status: param(url, 'status'),
        liability,
        organisationId: param(url, 'organisationId'),
        cursor: param(url, 'cursor'),
      });
      if (page === 'bad-cursor')
        return apiError('SYS-400', 'invalid cursor', {}, { field: 'cursor' });
      return json(page);
    },
    [
      ADMIN,
      { ...ADMIN, query: { liability: 'skipa' } },
      { ...ADMIN, query: { status: 'paid', organisationId: BODES } },
      { ...ADMIN, query: { cursor: 'nope' } },
    ],
  ),

  mock(
    'listAdminReconItems',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      if (empty()) return json({ data: [], nextCursor: null });
      const status = param(url, 'status');
      if (status !== null && status !== 'open' && status !== 'resolved')
        return apiError('SYS-400', 'status is open or resolved', {}, { field: 'status' });
      const page = platformReconItems({
        status,
        organisationId: param(url, 'organisationId'),
        cause: param(url, 'cause'),
        cursor: param(url, 'cursor'),
      });
      if (page === 'bad-cursor')
        return apiError('SYS-400', 'invalid cursor', {}, { field: 'cursor' });
      return json(page);
    },
    [
      ADMIN,
      { ...ADMIN, query: { status: 'open' } },
      { ...ADMIN, query: { organisationId: BODES, cause: 'pos_missing' } },
      { ...ADMIN, query: { cursor: 'nope' } },
    ],
  ),

  mock(
    'runPlatformRecon',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ date?: unknown; organisationId?: unknown }>(request);
      const date = typeof body?.date === 'string' ? dateParam(body.date) : undefined;
      if (date === undefined)
        return apiError('SYS-400', 'date is like 2026-11-22', {}, { field: 'date' });
      const organisationId = typeof body?.organisationId === 'string' ? body.organisationId : null;
      const result = runPlatformRecon(date, organisationId);
      if (result === 'not-ended')
        return apiError(
          'SYS-400',
          'only a day that has ended can be matched',
          {},
          { field: 'date' },
        );
      return json(result, 202);
    },
    [
      { ...ADMIN, body: { date: '2026-11-20' } },
      { ...ADMIN, body: { date: '2026-11-20', organisationId: BODES } },
      { ...ADMIN, body: { date: '2999-01-01' } },
    ],
  ),

  mock(
    'recordReceivablePayment',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ amountKobo?: unknown; reason?: unknown }>(request);
      const result = recordReceivablePayment(
        params.organisationId ?? '',
        body ?? {},
        'Tolu Adebayo',
      );
      if (result === 'nothing-owed') return apiError('SYS-409', 'this store owes nothing');
      if (result === 'over') return apiError('SYS-409', 'more than the store owes');
      if ('field' in result)
        return apiError('SYS-400', result.message, {}, { field: result.field });
      return json(result, 201);
    },
    [
      {
        ...ADMIN,
        params: { organisationId: ORG.harbour },
        body: { amountKobo: 600_000, reason: 'Bank transfer, ref 000987654321' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG.harbour },
        body: { amountKobo: 99_000_000, reason: 'Bank transfer, ref 000987654321' },
      },
      {
        ...ADMIN,
        params: { organisationId: ORG.harbour },
        body: { amountKobo: 0, reason: 'Bank transfer, ref 0' },
      },
      {
        ...ADMIN,
        params: { organisationId: MISSING },
        body: { amountKobo: 100, reason: 'Bank transfer today' },
      },
    ],
  ),
];
