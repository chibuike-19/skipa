// Staff and roles (SD-Staff, RB-01, RB-03, RB-04): the team in the person's branches (head office:
// the whole organisation), and what they can do: invite by email (AD-04), resend or cancel an
// invite, change someone's role or branches, suspend or restore them, remove them. The API applies
// the same rules (who may manage whom, one branch for an exit checker, nobody changes themselves);
// these helpers only decide what to offer.
import { canInvite, INVITABLE_ROLES, ROLES, surfaceForRole, type Role } from '@skipa/domain/rbac';
import { idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';

export type StaffMember = Schema<'StaffMember'>;
export type StaffInvite = Schema<'StaffInvite'>;
export type StaffPatch = Schema<'StaffPatch'>;
export type StoreRole = StaffInvite['role'];

const STAFF_KEY = ['store', 'staff'] as const;

export const staffQuery = () =>
  queryOptions({
    queryKey: STAFF_KEY,
    queryFn: () => unwrap(api.GET('/v1/store/staff')),
    staleTime: 0,
  });

const asRole = (role: string): Role | null =>
  (ROLES as readonly string[]).includes(role) ? (role as Role) : null;

const STORE_ROLES: readonly StoreRole[] = ['exit_checker', 'store_manager', 'head_office_admin'];

/** The roles this person may give: AD §6.3 (a manager can't make anyone head office). */
export function rolesFor(role: string): StoreRole[] {
  const r = asRole(role);
  if (r === null) return [];
  return STORE_ROLES.filter((x) => INVITABLE_ROLES[r].includes(x));
}

/** Whether `actor` may change `member` at all (the API's rule, and never themselves). */
export function mayManage(actor: { id: string; role: string }, member: StaffMember): boolean {
  const r = asRole(actor.role);
  return r !== null && member.id !== actor.id && canInvite(r, member.role);
}

/** The app they sign in to: exit mode or the dashboard. */
export const surfaceOf = (role: StaffMember['role']) => surfaceForRole(role);

/** Branch choice rules (the API's checkBranches): none for head office, exactly one for an exit
 * checker, at least one otherwise. Returns the problem, or null. */
export function branchProblem(
  role: StoreRole,
  branchIds: readonly string[],
): 'branch' | 'branches' | null {
  if (role === 'head_office_admin') return null;
  if (role === 'exit_checker') return branchIds.length === 1 ? null : 'branch';
  return branchIds.length === 0 ? 'branches' : null;
}

/** What to send for a role: head office covers every branch, so sends none. */
export const branchesFor = (role: StoreRole, branchIds: readonly string[]): string[] =>
  role === 'head_office_admin' ? [] : [...branchIds].sort();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (value: string): boolean => EMAIL.test(value.trim());

// ---------- actions ----------

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: STAFF_KEY });
  };
}

/** One invite; the Idempotency-Key lives as long as the panel. */
export function useInvite() {
  const refresh = useRefresh();
  const key = useRef(crypto.randomUUID());
  return useMutation({
    mutationFn: (body: StaffInvite) =>
      unwrap(
        api.POST('/v1/store/staff/invites', {
          params: { header: idempotencyHeader(key.current) },
          body,
        }),
      ),
    onSettled: refresh,
  });
}

export type StaffSession = Schema<'SessionInfo'>;

/** A person's signed-in devices (gap 20). */
export const sessionsQuery = (userId: string) =>
  queryOptions({
    queryKey: ['store', 'staff', userId, 'sessions'] as const,
    queryFn: () =>
      unwrap(api.GET('/v1/store/staff/{userId}/sessions', { params: { path: { userId } } })),
    staleTime: 0,
  });

/** "Chrome on Windows", "Safari on iPhone": enough to tell one device from another. */
export function deviceName(userAgent: string | null | undefined): string | null {
  if (userAgent === null || userAgent === undefined || userAgent === '') return null;
  const os = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(userAgent)
            ? 'Mac'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : null;
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : null;
  if (browser === null && os === null) return null;
  if (browser === null) return os;
  return os === null ? browser : `${browser} on ${os}`;
}

/** Removing someone, cancelling an invite and signing a device out take an optional reason. */
const removal = (reason: string | undefined) =>
  reason === undefined || reason.trim() === '' ? {} : { body: { reason: reason.trim() } };

export type StaffAction =
  | { kind: 'resend'; userId: string }
  | { kind: 'cancel' | 'remove'; userId: string; reason?: string }
  | { kind: 'endSession'; userId: string; sessionId: string; reason?: string }
  | { kind: 'update'; userId: string; patch: StaffPatch };

export function useStaffAction() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (action: StaffAction): Promise<void> => {
      const path = { userId: action.userId };
      switch (action.kind) {
        case 'resend':
          await unwrap(api.POST('/v1/store/staff/{userId}/invite/resend', { params: { path } }));
          return;
        case 'cancel':
          await unwrap(
            api.DELETE('/v1/store/staff/{userId}/invite', {
              params: { path },
              ...removal(action.reason),
            }),
          );
          return;
        case 'remove':
          await unwrap(
            api.DELETE('/v1/store/staff/{userId}', { params: { path }, ...removal(action.reason) }),
          );
          return;
        case 'endSession':
          await unwrap(
            api.DELETE('/v1/store/staff/{userId}/sessions/{sessionId}', {
              params: { path: { ...path, sessionId: action.sessionId } },
              ...removal(action.reason),
            }),
          );
          return;
        case 'update':
          await unwrap(
            api.PATCH('/v1/store/staff/{userId}', { params: { path }, body: action.patch }),
          );
          return;
      }
    },
    onSettled: refresh,
  });
}
