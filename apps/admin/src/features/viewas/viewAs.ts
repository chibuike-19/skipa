// "View as store" (SA-03, SA-ViewAs): a super admin opens a store's dashboard read-only, as its
// head office (all branches, or one), with a reason kept in the store's audit log. startViewAs
// gives a store-surface token for at most an hour (30 minutes idle); the store dashboard is opened
// in a new tab at /view-as with the token in the URL fragment, which never reaches a server. The
// API refuses every write in a store view (AUTH-008).
import { unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type AdminBranch = Schema<'AdminBranch'>;
export type ViewAsToken = Schema<'ViewAsGrant'>;

/** The API's bounds on the reason (ViewAsRequest). */
export const VIEW_AS_REASON = { min: 10, max: 300 } as const;

export const branchesQuery = (organisationId: string) =>
  queryOptions({
    queryKey: ['admin', 'stores', organisationId, 'branches'] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/admin/organisations/{organisationId}/branches', {
          params: { path: { organisationId } },
        }),
      ),
    staleTime: 60_000,
  });

export function useStartViewAs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { organisationId: string; branchId: string | null; reason: string }) =>
      unwrap(
        api.POST('/v1/admin/view-as', {
          body: {
            organisationId: body.organisationId,
            ...(body.branchId === null ? {} : { branchId: body.branchId }),
            reason: body.reason,
          },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });
}

/** Where the store dashboard lives (VITE_STORE_URL; stores.skipa.ng in production). */
export function storeUrl(): string {
  return (import.meta.env.VITE_STORE_URL ?? 'https://stores.skipa.ng').replace(/\/+$/, '');
}

/** The store dashboard's view-as entry, carrying the token in the fragment. */
export function viewAsUrl(view: ViewAsToken, reason: string, base = storeUrl()): string {
  const fragment = new URLSearchParams({
    token: view.token,
    expiresAt: view.expiresAt,
    reason,
  });
  return `${base}/view-as#${fragment.toString()}`;
}
