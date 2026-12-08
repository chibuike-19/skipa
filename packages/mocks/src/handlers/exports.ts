// Store · Data: exports (SD-05), as apps/api exports/routes.ts and service.ts. A manager exports
// their branches; head office any branch or all of them, and alone the audit log and shopper list.
// Each export can be followed by its owner (head office: everyone's) and downloaded for 24 hours.
import {
  HEAD_OFFICE_ONLY,
  PLATFORM_ONLY,
  STORE_DATASETS,
  storeExports,
  type MockExport,
} from '../exports.ts';
import { storeAudit } from '../audit.ts';
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { BRANCHES, HEAD_OFFICE, STAFF } from '../seed.ts';
import { auth } from '../state.ts';
import { surfaceOf } from './platform.ts';

const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const IKEJA = BRANCHES[1]?.branch.branchId ?? '';

type User = typeof STAFF.store | typeof HEAD_OFFICE;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE = 50;
const ID = /^[0-9a-f-]{36}$/;
const bad = (field: string, message: string) => apiError('SYS-400', message, {}, { field });

function mayFollow(u: User, row: MockExport) {
  return (
    !row.platform &&
    row.organisationId === u.organisationId &&
    (u.role === 'head_office_admin' || row.requestedBy === u.id)
  );
}

export const exportMocks: MockDefinition[] = [
  mock(
    'createExport',
    async ({ request }) => {
      if (!auth.isSignedIn('store')) return apiError('AUTH-001');
      const u = auth.storeUser();
      const body = await readJson<{ dataset?: string; format?: string; filters?: unknown }>(
        request,
      );
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const dataset = body.dataset ?? '';
      if (PLATFORM_ONLY.has(dataset)) return bad('dataset', `${dataset} is for the Skipa team`);
      if (!(STORE_DATASETS as readonly string[]).includes(dataset))
        return bad('dataset', 'unknown dataset');
      if (HEAD_OFFICE_ONLY.has(dataset) && u.role !== 'head_office_admin')
        return apiError('AUTH-005', `${dataset} exports are for head office`);
      if (body.format !== 'csv') return bad('format', 'only csv exports are available for now');
      const raw = (body.filters ?? {}) as Record<string, unknown>;
      if (typeof raw !== 'object' || Array.isArray(raw))
        return bad('filters', 'filters is an object');
      const unknown = Object.keys(raw).filter((k) => !['from', 'to', 'branchId'].includes(k));
      if ('organisationId' in raw)
        return bad('filters.organisationId', 'stores export their own data');
      if (unknown.length > 0) return bad('filters', `unknown filters: ${unknown.join(', ')}`);
      const filters: Record<string, string> = {};
      for (const k of ['from', 'to', 'branchId']) {
        const v = raw[k];
        if (v === undefined || v === null || v === '') continue;
        if (typeof v !== 'string') return bad(`filters.${k}`, `${k} is text`);
        if (k !== 'branchId' && !DATE.test(v))
          return bad(`filters.${k}`, `${k} is a date like 2026-12-01`);
        if (k === 'branchId' && !ID.test(v)) return bad('filters.branchId', 'branchId is an id');
        filters[k] = v;
      }
      const all = BRANCHES.filter((b) => b.branch.organisationId === u.organisationId).map(
        (b) => b.branch.branchId,
      );
      const mine =
        u.role === 'head_office_admin' ? all : all.filter((b) => u.branchIds.includes(b));
      if (filters.branchId !== undefined && !mine.includes(filters.branchId))
        return apiError('AUTH-005', 'not your branch');
      const row = storeExports.create({
        organisationId: u.organisationId,
        platform: false,
        requestedBy: u.id,
        requestedByName: u.name,
        dataset,
        filters,
        scope: {
          branchIds: filters.branchId === undefined ? mine : [filters.branchId],
          from: filters.from ?? null,
          to: filters.to ?? null,
        },
        fail: getScenario() === 'export-fails',
      });
      // As the API: every export is in the audit log, with who took it (SD-05).
      storeAudit.record({
        organisationId: u.organisationId,
        actorName: u.name,
        actorRole: u.role,
        action: 'export.create',
        targetType: 'export',
        targetId: row.id,
        branchId: null,
        before: null,
        after: { dataset, filters },
        reason: null,
      });
      return json(storeExports.view(row), 202);
    },
    [
      {
        signIn: MANAGER,
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0001' },
        body: { dataset: 'receipts', format: 'csv', filters: {} },
      },
      {
        signIn: HEAD,
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0011' },
        body: {
          dataset: 'exit_checks',
          format: 'csv',
          filters: { from: '2026-11-01', to: '2026-11-30', branchId: IKEJA },
        },
      },
      {
        signIn: MANAGER,
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0002' },
        body: { dataset: 'audit_log', format: 'csv', filters: {} },
      },
      {
        signIn: MANAGER,
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0003' },
        body: { dataset: 'receipts', format: 'xlsx', filters: {} },
      },
      {
        signIn: MANAGER,
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0012' },
        body: { dataset: 'receipts', format: 'csv', filters: { branchId: IKEJA } },
      },
      {
        signIn: HEAD,
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0004' },
        body: { dataset: 'stores', format: 'csv', filters: {} },
      },
      {
        signIn: HEAD,
        headers: { 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0005' },
        body: { dataset: 'refunds', format: 'csv', filters: { from: '1 Dec' } },
      },
    ],
  ),

  mock(
    'listStoreExports',
    ({ url }) => {
      // Head office: every export the store made; a manager: their own (gap 61).
      if (!auth.isSignedIn('store')) return apiError('AUTH-001');
      const u = auth.storeUser();
      const rows =
        getScenario() === 'empty-states'
          ? []
          : storeExports.list(u.organisationId).filter((x) => mayFollow(u, x));
      const cursor = url.searchParams.get('cursor');
      const offset = cursor === null ? 0 : /^o\d+$/.test(cursor) ? Number(cursor.slice(1)) : -1;
      if (offset < 0) return apiError('SYS-400', 'bad cursor', {}, { field: 'cursor' });
      return json({
        data: rows
          .slice(offset, offset + PAGE)
          .map((x) => ({ ...storeExports.view(x), requestedByName: x.requestedByName })),
        nextCursor: offset + PAGE < rows.length ? `o${offset + PAGE}` : null,
      });
    },
    [{ signIn: HEAD }, { signIn: MANAGER }, { signIn: HEAD, query: { cursor: 'x' } }],
  ),

  mock(
    'getExport',
    ({ params }) => {
      if (!auth.isSignedIn('store')) return apiError('AUTH-001');
      const row = storeExports.get(params.exportId ?? '');
      if (row === undefined || !mayFollow(auth.storeUser(), row))
        return apiError('SYS-404', 'no such export');
      storeExports.advance(row);
      return json(storeExports.view(row));
    },
    [{ signIn: MANAGER, params: { exportId: '0193a1f2-0000-7000-8000-0000000e0000' } }],
  ),

  mock(
    'downloadExport',
    ({ request, params }) => {
      // The Skipa team downloads its own exports on the admin surface; stores theirs (SA-07).
      const admin = surfaceOf(request) === 'admin';
      if (!auth.isSignedIn(admin ? 'admin' : 'store')) return apiError('AUTH-001');
      const row = storeExports.get(params.exportId ?? '');
      if (row === undefined || (admin ? !row.platform : !mayFollow(auth.storeUser(), row)))
        return apiError('SYS-404', 'no such export');
      if (storeExports.view(row).downloadUrl === null || row.file === null)
        return apiError('SYS-404', 'this export is not ready or its link has expired');
      return new Response(storeExports.body(row), {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${storeExports.filename(row)}"`,
          'cache-control': 'private, no-store',
          'X-Request-Id': crypto.randomUUID(),
        },
      });
    },
    [{ signIn: MANAGER, params: { exportId: '0193a1f2-0000-7000-8000-0000000e0000' } }],
  ),
];
