// Every user for the super admin (SA-Users: 11.1), as apps/api identity listUsers answers: name,
// email, role, store, status, last sign-in and live sessions; removed people left out; newest id
// first, 50 a page; `q` matches name or email, `role` one role. Adunni Mart's team is the store
// dashboard's own (invites and removals show here too); the other stores and the Skipa team are fixed.
import { ORG, STAFF } from './seed.ts';
import { storeStaff } from './state.ts';

export type UserRole =
  'exit_checker' | 'store_manager' | 'head_office_admin' | 'super_admin' | 'support_agent';

export interface MockUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  organisationName: string | null;
  status: string;
  lastSignInAt: string | null;
  activeSessions: number;
}

const ORG_NAME: Record<string, string> = {
  [ORG.adunni]: 'Adunni Mart',
  [ORG.harbour]: 'Harbour Grocers',
};
const BODES = 'Bode’s Supermarket';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const uid = (n: number) => `0193a1f2-0000-7000-8000-00000000d${n.toString(16).padStart(3, '0')}`;

/** Other stores' people and the Skipa team; the admin's last sign-in is now. */
function others(): MockUser[] {
  const u = (
    n: number,
    name: string,
    email: string,
    role: UserRole,
    organisationName: string | null,
    status: string,
    lastSignIn: number | null,
    sessions: number,
  ): MockUser => ({
    id: uid(n),
    name,
    email,
    role,
    organisationName,
    status,
    lastSignInAt: lastSignIn === null ? null : ago(lastSignIn),
    activeSessions: sessions,
  });
  return [
    {
      id: STAFF.admin.id,
      name: STAFF.admin.name,
      email: STAFF.admin.email,
      role: 'super_admin',
      organisationName: null,
      status: 'active',
      lastSignInAt: ago(0),
      activeSessions: 1,
    },
    u(
      1,
      'Kemi Adeyemi',
      'kemi@harbourgrocers.example',
      'head_office_admin',
      ORG_NAME[ORG.harbour] ?? null,
      'active',
      60 * 20,
      0,
    ),
    u(
      2,
      'Sola Martins',
      'sola.m@harbourgrocers.example',
      'store_manager',
      ORG_NAME[ORG.harbour] ?? null,
      'active',
      45,
      1,
    ),
    u(
      3,
      'Ifeoma Eze',
      'ifeoma@harbourgrocers.example',
      'exit_checker',
      ORG_NAME[ORG.harbour] ?? null,
      'pending',
      null,
      0,
    ),
    u(4, 'Bode Akins', 'bode@bodes.example', 'head_office_admin', BODES, 'active', 60 * 26, 0),
    u(5, 'Grace Okon', 'grace@bodes.example', 'exit_checker', BODES, 'suspended', 60 * 24 * 32, 0),
    u(6, 'Ngozi Bello', 'ngozi@skipa.example', 'support_agent', null, 'active', 90, 1),
  ];
}

const PAGE = 50;

/** listUsers: the problem field on a bad filter, or one page. */
export function listUsers(query: {
  q: string | null;
  role: string | null;
  cursor: string | null;
}): { data: MockUser[]; nextCursor: string | null } | { field: string; message: string } {
  let before: string | null = null;
  if (query.cursor !== null && query.cursor !== '') {
    try {
      before = atob(query.cursor.replaceAll('-', '+').replaceAll('_', '/'));
    } catch {
      before = '';
    }
    if (!/^[0-9a-f-]{36}$/.test(before)) return { field: 'cursor', message: 'bad cursor' };
  }
  const adunni: MockUser[] = storeStaff.all().map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role,
    organisationName: ORG_NAME[ORG.adunni] ?? null,
    status: m.status,
    lastSignInAt: m.lastSignInAt,
    activeSessions: m.activeSessions,
  }));
  const q = query.q?.trim().toLowerCase() || null;
  const role = query.role?.trim() || null;
  const rows = [...adunni, ...others()]
    .filter(
      (u) => q === null || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    )
    .filter((u) => role === null || u.role === role)
    .filter((u) => before === null || u.id < before)
    .sort((a, b) => b.id.localeCompare(a.id));
  const data = rows.slice(0, PAGE);
  const last = data.at(-1);
  return {
    data,
    nextCursor:
      rows.length > PAGE && last !== undefined
        ? btoa(last.id).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
        : null,
  };
}
