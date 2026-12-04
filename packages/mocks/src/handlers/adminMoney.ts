// Super admin · Refunds and disputes, Reconciliation, Billing (Admin-A07: PY-09, 11.1, PO-07, SA-08,
// 8.4), as apps/api disputes/routes.ts and recon/routes.ts answer them.
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import {
  addReserveEntry,
  billingMonth,
  dateParam,
  monthParam,
  platformDisputes,
  platformReconDay,
  receivables,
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
];
