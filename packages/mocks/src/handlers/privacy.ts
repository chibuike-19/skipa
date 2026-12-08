// Store · Data and privacy (RB-04, RB-05, RB-07, NF-16), as apps/api audit and privacy routes: head
// office only (audit.read, data_requests.read; AUTH-005 for others). The audit log filters by action
// prefix and WAT dates; both logs come 50 a page with an opaque cursor.
import { storeAudit } from '../audit.ts';
import { apiError, json, mock, type MockDefinition } from '../http.ts';
import { getScenario } from '../scenarios.ts';
import { HEAD_OFFICE, STAFF } from '../seed.ts';
import { auth } from '../state.ts';

const MANAGER = { surface: 'store', email: STAFF.store.email } as const;
const HEAD = { surface: 'store', email: HEAD_OFFICE.email } as const;
const PAGE = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const encode = (n: number) => btoa(String(n)).replace(/=+$/, '');
function decode(cursor: string | null): number {
  if (cursor === null || cursor === '') return 0;
  try {
    return Number(atob(cursor));
  } catch {
    return Number.NaN;
  }
}

function headOffice(permission: string) {
  if (!auth.isSignedIn('store')) return apiError('AUTH-001');
  const u = auth.storeUser();
  if (!(u.permissions as readonly string[]).includes(permission))
    return apiError('AUTH-005', 'head office only');
  return u;
}

function page<T>(rows: readonly T[], cursor: string | null) {
  const offset = decode(cursor);
  if (!Number.isSafeInteger(offset) || offset < 0) return null;
  return {
    data: rows.slice(offset, offset + PAGE),
    nextCursor: rows.length > offset + PAGE ? encode(offset + PAGE) : null,
  };
}

/** The API's rows carry no organisation; the store's own is implied. */
function withoutOrganisation<T extends { organisationId: string }>(
  row: T,
): Omit<T, 'organisationId'> {
  const copy: Partial<T> = { ...row };
  delete copy.organisationId;
  return copy as Omit<T, 'organisationId'>;
}

const empty = () => getScenario() === 'empty-states';

export const privacyMocks: MockDefinition[] = [
  mock(
    'getStoreAuditLog',
    ({ url }) => {
      const u = headOffice('audit.read');
      if (u instanceof Response) return u;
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
        if (v !== null && !DATE.test(v))
          return apiError('SYS-400', `${field} must be a date`, {}, { field });
      // WAT days: from its start, to the start of the day after `to`.
      const end =
        to === null
          ? null
          : new Date(new Date(`${to}T00:00:00+01:00`).getTime() + 86_400_000).toISOString();
      const rows = empty()
        ? []
        : storeAudit.list(u.organisationId, {
            action: q('action'),
            from: from === null ? null : new Date(`${from}T00:00:00+01:00`).toISOString(),
            to: end,
          });
      const result = page(rows, q('cursor'));
      if (result === null) return apiError('SYS-400', 'bad cursor', {}, { field: 'cursor' });
      return json({
        data: result.data.map(withoutOrganisation),
        nextCursor: result.nextCursor,
      } as never);
    },
    [
      { signIn: HEAD },
      { signIn: HEAD, query: { action: 'export.' } },
      { signIn: HEAD, query: { cursor: encode(PAGE) } },
      { signIn: HEAD, query: { from: '2026-11-01', to: '2026-11-30' } },
      { signIn: HEAD, query: { from: 'yesterday' } },
      { signIn: MANAGER },
    ],
  ),

  mock(
    'getAdminAccessLog',
    ({ url }) => {
      const u = headOffice('audit.read');
      if (u instanceof Response) return u;
      const rows = empty() ? [] : storeAudit.access(u.organisationId).map(withoutOrganisation);
      const result = page(rows, url.searchParams.get('cursor'));
      if (result === null) return apiError('SYS-400', 'bad cursor', {}, { field: 'cursor' });
      return json(result);
    },
    [{ signIn: HEAD }, { signIn: MANAGER }],
  ),

  mock(
    'listStoreDataRequests',
    () => {
      const u = headOffice('data_requests.read');
      if (u instanceof Response) return u;
      const rows = empty() ? [] : storeAudit.requests(u.organisationId);
      return json(
        rows.map((r) => ({
          id: r.id,
          type: r.type,
          status: r.status,
          dueAt: r.dueAt,
          downloadUrl: null,
          createdAt: r.createdAt,
          completedAt: r.completedAt,
          shopperLabel: r.shopperLabel,
        })),
      );
    },
    [{ signIn: HEAD }, { signIn: MANAGER }],
  ),
];
