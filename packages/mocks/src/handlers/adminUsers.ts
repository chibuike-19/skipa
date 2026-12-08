// Super admin · Users and roles and the Audit log (SA-Users, SA-Audit: 11.1, RB-04, SA-07), as apps/api
// identity listUsers, audit platformLog and exports adminCreate/adminGet answer them. Everyone
// signed in to the admin reads and exports (the API's admin.read); every export is in the log.
import { getOrganisation } from '../admin.ts';
import { storeAudit, type PlatformAuditEntry } from '../audit.ts';
import { storeExports } from '../exports.ts';
import { apiError, empty, json, mock, readJson, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { ORG, STAFF } from '../seed.ts';
import { endSessions, inviteTeamMember, listUsers, userSummary } from '../users.ts';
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

const storeName = (organisationId: string | null): string | null =>
  organisationId === null ? null : (getOrganisation(organisationId)?.name ?? null);

/**
 * The caller's network only, as the API keeps it (`102.89.•.•`). The mock gives each person one;
 * jobs and entries from before the column have none.
 */
const IP_OF: Record<string, string> = {
  'Tolu Adebayo': '102.89.•.•',
  'Ngozi Bello': '102.89.•.•',
  'Kemi Adeyemi': '105.112.•.•',
  'Bisi Kalu': '197.210.•.•',
  'Femi Ogunleye': '129.205.•.•',
  'Chidi O.': '197.210.•.•',
};

/** The API's AuditEntry names the store (or none for the Skipa team's own settings) and the IP. */
function withStore(entry: PlatformAuditEntry) {
  const out: Partial<PlatformAuditEntry> & {
    organisationName: string | null;
    ip: string | null;
  } = {
    ...entry,
    organisationName: storeName(entry.organisationId),
    ip: IP_OF[entry.actorName] ?? null,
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
      const page = listUsers({
        q: q('q'),
        role: q('role'),
        scope: q('scope'),
        cursor: q('cursor'),
      });
      if ('field' in page) return bad(page.field, page.message);
      return json(getScenario() === 'empty-states' ? { data: [], nextCursor: null } : page);
    },
    [
      ADMIN,
      { ...ADMIN, query: { q: 'adunni' } },
      { ...ADMIN, query: { role: 'exit_checker' } },
      { ...ADMIN, query: { cursor: 'not-a-cursor' } },
      { ...ADMIN, query: { scope: 'skipa_team' } },
      { ...ADMIN, query: { scope: 'live_sessions' } },
    ],
  ),

  mock(
    'getUserSummary',
    ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      return json(
        getScenario() === 'empty-states'
          ? { all: 0, skipaTeam: 0, liveSessions: 0, pending: 0, suspended: 0 }
          : userSummary(),
      );
    },
    [ADMIN],
  ),

  mock(
    'inviteSkipaTeamMember',
    async ({ request }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ name?: unknown; email?: unknown; role?: unknown }>(request);
      const out = inviteTeamMember(body ?? {});
      if (out === 'exists') return apiError('SYS-409', 'someone already has this email');
      if ('field' in out) return bad(out.field, out.message);
      storeAudit.recordPlatform({
        organisationId: null,
        actorName: STAFF.admin.name,
        actorRole: 'super_admin',
        action: 'user.invite',
        targetType: 'user',
        targetId: out.id,
        branchId: null,
        before: null,
        after: { role: out.role, email: out.email },
        reason: null,
      });
      return json(out, 201);
    },
    [
      {
        ...ADMIN,
        body: { name: 'Dayo Bankole', email: 'dayo@skipa.example', role: 'support_agent' },
      },
      {
        ...ADMIN,
        body: { name: 'Ngozi Bello', email: 'ngozi@skipa.example', role: 'support_agent' },
      },
      {
        ...ADMIN,
        body: { name: 'Dayo Bankole', email: 'dayo2@skipa.example', role: 'super_admin' },
      },
    ],
  ),

  mock(
    'endUserSessions',
    async ({ request, params }) => {
      const denied = adminGate(request);
      if (denied !== null) return denied;
      const body = await readJson<{ reason?: unknown }>(request);
      const out = endSessions(params.userId ?? '', STAFF.admin.id, body?.reason);
      if (out === 'not-found') return apiError('SYS-404', 'no such user');
      if (out === 'own') return apiError('SYS-409', 'this is your own account: sign out instead');
      if ('field' in out) return bad(out.field, out.message);
      storeAudit.recordPlatform({
        organisationId: null,
        actorName: STAFF.admin.name,
        actorRole: 'super_admin',
        action: 'user.sessions_end',
        targetType: 'user',
        targetId: out.id,
        branchId: null,
        before: { activeSessions: out.activeSessions },
        after: { activeSessions: 0 },
        reason: typeof body?.reason === 'string' ? body.reason.trim() : null,
      });
      return empty(204);
    },
    [
      {
        ...ADMIN,
        params: { userId: '0193a1f2-0000-7000-8000-00000000d002' },
        body: { reason: 'Lost phone, reported by Harbour' },
      },
      {
        ...ADMIN,
        params: { userId: STAFF.admin.id },
        body: { reason: 'Testing my own account' },
      },
      {
        ...ADMIN,
        params: { userId: '0193a1f2-0000-7000-8000-0000000fffff' },
        body: { reason: 'Lost phone, reported by Harbour' },
      },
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
              q: q('q'),
              storeName,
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
      { ...ADMIN, query: { q: 'harbour' } },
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
