// Store · Analytics (SD-Analytics, 13.3, SD-07), as apps/api reports/service.ts: managers see their
// branches, head office the organisation or one branch. The loss report and loss counts are for
// pilot organisations only (CS-07): AUTH-005 on the paid plan (`paid-plan` scenario).
import { STORE_REPORTS, type StoreReport } from '@skipa/domain/reports';

import {
  isFailure,
  lossReport,
  recordLossCount,
  storeReport,
  type LossFailure,
  type ReportFailure,
} from '../analytics.ts';
import { storeCatalogue } from '../catalogue.ts';
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { BRANCHES, CATALOGUE_CATEGORIES, HEAD_OFFICE, STAFF } from '../seed.ts';
import { auth, storePlan } from '../state.ts';

const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const LEKKI = BRANCHES[0]?.branch.branchId ?? '';
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';
const DRINKS = CATALOGUE_CATEGORIES[0].id;

type User = typeof STAFF.store | typeof HEAD_OFFICE;

function user(): User | Response {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  return auth.storeUser();
}

/** The branches a report covers: one the person may see, or all of theirs (branchScope). */
function scope(u: User, branchId: string | null): string[] | Response {
  const all = BRANCHES.filter((b) => b.branch.organisationId === u.organisationId).map(
    (b) => b.branch.branchId,
  );
  const mine = u.role === 'head_office_admin' ? all : all.filter((b) => u.branchIds.includes(b));
  if (branchId !== null && branchId !== '') {
    if (!mine.includes(branchId)) return apiError('AUTH-005', 'not your branch');
    return [branchId];
  }
  return mine;
}

const pilotOnly = (u: User) =>
  storePlan(u) === 'pilot' ? null : apiError('AUTH-005', 'the loss programme is for pilot stores');

export const analyticsMocks: MockDefinition[] = [
  mock(
    'getStoreReport',
    ({ params, url }) => {
      const u = user();
      if (u instanceof Response) return u;
      const report = params.report as StoreReport;
      if (!(STORE_REPORTS as readonly string[]).includes(report)) return apiError('SYS-404');
      const branchId = url.searchParams.get('branchId');
      const branches = scope(u, branchId);
      if (branches instanceof Response) return branches;
      const q = (k: string) => url.searchParams.get(k) ?? undefined;
      const from = q('from');
      const to = q('to');
      const granularity = q('granularity');
      const result = storeReport(
        report,
        {
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
          ...(granularity === undefined ? {} : { granularity }),
          branchId: branchId === '' ? null : branchId,
        },
        branches,
      );
      if (isFailure<ReportFailure>(result))
        return apiError('SYS-400', result.message, {}, { field: result.field });
      return json(result as never);
    },
    [
      { signIn: MANAGER, params: { report: 'traffic' } },
      { signIn: MANAGER, params: { report: 'sales' }, query: { granularity: 'hour' } },
      { signIn: HEAD, params: { report: 'payments' }, query: { branchId: IKEJA } },
      { signIn: HEAD, params: { report: 'products' }, query: { granularity: 'week' } },
      { signIn: MANAGER, params: { report: 'funnel' }, query: { branchId: IKEJA } },
      { signIn: MANAGER, params: { report: 'support' }, query: { from: 'yesterday' } },
      { signIn: HEAD, params: { report: 'exit_loss' }, query: { granularity: 'minute' } },
    ],
  ),

  mock(
    'getLossReport',
    ({ url }) => {
      const u = user();
      if (u instanceof Response) return u;
      const refused = pilotOnly(u);
      if (refused !== null) return refused;
      const branches = scope(u, null);
      if (branches instanceof Response) return branches;
      const result = lossReport(
        u.organisationId,
        branches,
        url.searchParams.get('weekStart'),
        storeCatalogue.baselines(),
      );
      if (isFailure<LossFailure>(result))
        return apiError(
          result.code,
          result.message,
          {},
          'field' in result ? { field: result.field } : undefined,
        );
      return json(result as never);
    },
    [
      { signIn: HEAD },
      { signIn: MANAGER, query: { weekStart: '2026-11-17' } },
      { signIn: HEAD, query: { weekStart: '2026-11-18' } },
    ],
  ),

  mock(
    'recordLossCount',
    async ({ request }) => {
      const u = user();
      if (u instanceof Response) return u;
      const refused = pilotOnly(u);
      if (refused !== null) return refused;
      const body = await readJson<{
        branchId?: string;
        categoryId?: string;
        weekStart?: string;
        lossKobo?: number;
      }>(request);
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const branches = scope(u, body.branchId ?? '');
      if (branches instanceof Response) return branches;
      if (!CATALOGUE_CATEGORIES.some((c) => c.id === body.categoryId))
        return apiError('SYS-400', 'no such category', {}, { field: 'categoryId' });
      const failure = recordLossCount({
        branchId: body.branchId ?? '',
        categoryId: body.categoryId ?? '',
        weekStart: body.weekStart ?? '',
        lossKobo: body.lossKobo ?? -1,
      });
      if (failure !== null)
        return apiError(
          failure.code,
          failure.message,
          {},
          'field' in failure ? { field: failure.field } : undefined,
        );
      return empty(201);
    },
    [
      {
        signIn: HEAD,
        body: { branchId: IKEJA, categoryId: DRINKS, weekStart: '2026-11-17', lossKobo: 120_000 },
      },
      {
        signIn: MANAGER,
        body: { branchId: IKEJA, categoryId: DRINKS, weekStart: '2026-11-17', lossKobo: 1 },
      },
      {
        signIn: MANAGER,
        body: { branchId: LEKKI, categoryId: DRINKS, weekStart: '2026-11-18', lossKobo: 1 },
      },
    ],
  ),
];
