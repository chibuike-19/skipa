// Users and roles (Admin-A10, SA-Users; 11.1): every store and Skipa user, their role, how they sign
// in, their last sign-in and live sessions. Search (name or email) and role go to the API, 50 a page.
import { unwrap, type Schema } from '@skipa/api-client';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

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

/** The page's tabs: everyone, the Skipa team, people signed in now (`scope` on the API). */
export const USER_TABS = ['all', 'skipa_team', 'live_sessions'] as const;
export type UserTab = (typeof USER_TABS)[number];
export const isUserTab = (v: unknown): v is UserTab =>
  typeof v === 'string' && (USER_TABS as readonly string[]).includes(v);

export const userSummaryQuery = queryOptions({
  queryKey: ['admin', 'users', 'summary'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/users/summary')),
  staleTime: 30_000,
});

export const usersQuery = (filter: { q: string; role: Role | null; tab?: UserTab }) =>
  infiniteQueryOptions({
    queryKey: ['admin', 'users', filter] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/admin/users', {
          params: {
            query: {
              ...(filter.q === '' ? {} : { q: filter.q }),
              ...(filter.role === null ? {} : { role: filter.role }),
              ...(filter.tab === undefined || filter.tab === 'all' ? {} : { scope: filter.tab }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? null,
    staleTime: 30_000,
  });

export type TeamRole = Schema<'SkipaTeamInvite'>['role'];

/** Invite a super admin or support agent (super admin only; the link works once, 7 days). */
export function useInviteTeamMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Schema<'SkipaTeamInvite'>) => unwrap(api.POST('/v1/admin/users', { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });
}

/** Sign someone out everywhere, with a reason for the audit log (not your own account). */
export function useEndSessions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: string; reason: string }) =>
      unwrap(
        api.DELETE('/v1/admin/users/{userId}/sessions', {
          params: { path: { userId: input.userId } },
          body: { reason: input.reason },
        }),
      ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });
}
