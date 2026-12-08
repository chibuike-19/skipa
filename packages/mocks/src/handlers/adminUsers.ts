// Super admin · Users and roles and the Audit log (SA-Users, SA-Audit: 11.1, RB-04, SA-07), as apps/api
// identity listUsers, audit platformLog and exports adminCreate/adminGet answer them. Everyone
// signed in to the admin reads and exports (the API's admin.read); every export is in the log.
import { getOrganisation } from '../admin.ts';
import { storeAudit, type PlatformAuditEntry } from '../audit.ts';
import { storeExports } from '../exports.ts';
import { apiError, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { ORG, STAFF } from '../seed.ts';
import { listUsers } from '../users.ts';
import { adminGate } from './admin.ts';

const ADMIN = {
  headers: { 'X-Skipa-Client': 'admin/0.0.0' },
  signIn: { surface: 'admin' as const },
};

/** audit/service.ts PAGE. */
const PAGE = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/;
const bad = (field: string, message: string) => apiError('SYS-400', message, {}, { field });
const encode = (n: number) => btoa(String(n)).replace(/=+$/, '');
function decode(cursor: string | null): number | null {
  if (cursor === null || cursor === '') return 0;
  try {
    const n = Number(atob(cursor));
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}
/** A WAT date's start, or the start of the day after (for `to`, inclusive). */
const watStart = (date: string, next: boolean) =>
  new Date(Date.parse(`${date}T00:00:00+01:00`) + (next ? 86_400_000 : 0)).toISOString();

const DATASETS = [
  'receipts',
  'exit_checks',
  'refunds',
  'disputes',
  'support_tickets',
  'shoppers',
  'reconciliation',
  'audit_log',
  'transactions',
  'stores',
];

/** The API's AuditEntry names the store (or none for the Skipa team's own settings). */
function withStore(entry: PlatformAuditEntry) {
  const out: Partial<PlatformAuditEntry> & { organisationName: string | null } = {
    ...entry,
    organisationName:
      entry.organisationId === null ? null : (getOrganisation(entry.organisationId)?.name ?? null),
  };
  delete out.organisationId;
  return out;
}

export const adminUsersMocks: MockDefinition[] = [
  mock(
    'listUsers',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const q = (k: string) => url.searchParams.get(k);
      const page = listUsers({ q: q('q'), role: q('role'), cursor: q('cursor') });
      if ('field' in page) return bad(page.field, page.message);
      return json(getScenario() === 'empty-states' ? { data: [], nextCursor: null } : page);
    },
    [
      ADMIN,
      { ...ADMIN, query: { q: 'adunni' } },
      { ...ADMIN, query: { role: 'exit_checker' } },
      { ...ADMIN, query: { cursor: 'not-a-cursor' } },
    ],
  ),

  mock(
    'getAuditLog',
    ({ request, url }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const q = (k: string) => {
        const v = url.searchParams.get(k)?.trim();
        return v === undefined || v === '' ? null : v;
      };
      const from = q('from');
      const to = q('to');
      for (const [field, v] of [
        ['from', from],
        ['to', to],
      ] as const)
        if (v !== null && !DATE.test(v)) return bad(field, `${field} must be a date`);
      const organisationId = q('organisationId');
      if (organisationId !== null && !ID.test(organisationId))
        return bad('organisationId', 'organisationId is an id');
      const offset = decode(q('cursor'));
      if (offset === null) return bad('cursor', 'bad cursor');
      const rows =
        getScenario() === 'empty-states'
          ? []
          : storeAudit.platformList({
              organisationId,
              action: q('action'),
              from: from === null ? null : watStart(from, false),
              to: to === null ? null : watStart(to, true),
            });
      return json({
        data: rows.slice(offset, offset + PAGE).map(withStore),
        nextCursor: rows.length > offset + PAGE ? encode(offset + PAGE) : null,
      } as never);
    },
    [
      ADMIN,
      { ...ADMIN, query: { organisationId: ORG.harbour } },
      { ...ADMIN, query: { action: 'feature_flag.', from: '2026-11-01', to: '2026-12-31' } },
      { ...ADMIN, query: { cursor: encode(PAGE) } },
      { ...ADMIN, query: { from: 'last week' } },
    ],
  ),

  mock(
    'createAdminExport',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ dataset?: string; format?: string; filters?: unknown }>(
        request,
      );
      if (body === undefined) return apiError('SYS-400', 'a JSON body is required');
      const dataset = body.dataset ?? '';
      if (!DATASETS.includes(dataset)) return bad('dataset', 'unknown dataset');
      if (body.format !== 'csv') return bad('format', 'only csv exports are available for now');
      const raw = (body.filters ?? {}) as Record<string, unknown>;
      if (typeof raw !== 'object' || Array.isArray(raw))
        return bad('filters', 'filters is an object');
      const known = ['from', 'to', 'branchId', 'organisationId'];
      const unknown = Object.keys(raw).filter((k) => !known.includes(k));
      if (unknown.length > 0) return bad('filters', `unknown filters: ${unknown.join(', ')}`);
      const filters: Record<string, string> = {};
      for (const k of known) {
        const v = raw[k];
        if (v === undefined || v === null || v === '') continue;
        if (typeof v !== 'string') return bad(`filters.${k}`, `${k} is text`);
        if ((k === 'from' || k === 'to') && !DATE.test(v))
          return bad(`filters.${k}`, `${k} is a date like 2026-12-01`);
        if ((k === 'branchId' || k === 'organisationId') && !ID.test(v))
          return bad(`filters.${k}`, `${k} is an id`);
        filters[k] = v;
      }
      const organisationId = filters.organisationId ?? null;
      const row = storeExports.create({
        organisationId,
        platform: true,
        requestedBy: STAFF.admin.id,
        requestedByName: STAFF.admin.name,
        dataset,
        filters,
        scope: {
          branchIds: [],
          from: filters.from ?? null,
          to: filters.to ?? null,
          platform: { organisationId },
        },
        fail: getScenario() === 'export-fails',
      });
      // As the API: every export is in the audit log (SA-07).
      storeAudit.recordPlatform({
        organisationId,
        actorName: STAFF.admin.name,
        actorRole: 'super_admin',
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
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0101' },
        body: { dataset: 'audit_log', format: 'csv', filters: { from: '2026-11-28' } },
      },
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0102' },
        body: { dataset: 'audit_log', format: 'csv', filters: { organisationId: 'adunni' } },
      },
      {
        ...ADMIN,
        headers: { ...ADMIN.headers, 'Idempotency-Key': '0193a1f2-0000-7000-8000-0000000e0103' },
        body: { dataset: 'stores', format: 'xlsx', filters: {} },
      },
    ],
  ),

  mock(
    'getAdminExport',
    ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const row = storeExports.get(params.exportId ?? '');
      if (row === undefined || !row.platform) return apiError('SYS-404', 'no such export');
      storeExports.advance(row);
      return json(storeExports.view(row));
    },
    [{ ...ADMIN, params: { exportId: '0193a1f2-0000-7000-8000-0000000e0000' } }],
  ),
];
