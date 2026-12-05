// Users and roles (Admin-A10, SA-Users; 11.1): every store and Skipa user, their role, how they sign
// in, their last sign-in and live sessions. Search (name or email) and role go to the API, 50 a page.
import { unwrap, type Schema } from '@skipa/api-client';
import { infiniteQueryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type User = Schema<'UserAdmin'>;
export type Role = User['role'];

export const ROLES = [
  'super_admin',
  'support_agent',
  'head_office_admin',
  'store_manager',
  'exit_checker',
] as const satisfies readonly Role[];
export const isRole = (v: unknown): v is Role =>
  typeof v === 'string' && (ROLES as readonly string[]).includes(v);

/** The Skipa team: no store. */
export const isSkipaTeam = (u: User) => u.role === 'super_admin' || u.role === 'support_agent';

/** Exit checkers sign in with a phone code; everyone else with an email code (no passwords). */
export const signsInWith = (u: User): 'phone' | 'email' =>
  u.role === 'exit_checker' ? 'phone' : 'email';

export type UserChip = 'live' | 'invited' | 'suspended';
export const USER_CHIP: Record<string, UserChip> = {
  active: 'live',
  pending: 'invited',
  suspended: 'suspended',
};

export const usersQuery = (filter: { q: string; role: Role | null }) =>
  infiniteQueryOptions({
    queryKey: ['admin', 'users', filter] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/admin/users', {
          params: {
            query: {
              ...(filter.q === '' ? {} : { q: filter.q }),
              ...(filter.role === null ? {} : { role: filter.role }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? null,
    staleTime: 30_000,
  });
