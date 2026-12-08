// Shoppers (PRD 11.1, RB-05): found by a full phone number or a receipt number, masked unless this
// admin holds a grant for that shopper; one shopper's account; suspending it.
import { unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../../api.ts';
import { accessGrants } from './grants.ts';

export type ShopperAdmin = Schema<'ShopperAdmin'>;

/** A full Nigerian number ("0803 123 4567", "+234 803…"); anything else is a receipt number. */
export function searchOf(input: string): { phone: string } | { receiptNumber: string } | null {
  const text = input.trim();
  if (text === '') return null;
  const digits = text.replace(/[\s()-]/g, '');
  return /^\+?\d+$/.test(digits) ? { phone: digits } : { receiptNumber: text.toUpperCase() };
}

const grantHeader = (shopperId: string): Record<string, string> => {
  const g = accessGrants.get(shopperId);
  return g === undefined ? {} : { 'X-Skipa-Access-Grant': g.token };
};

export const shopperSearchQuery = (search: { phone: string } | { receiptNumber: string }) =>
  queryOptions({
    queryKey: ['admin', 'shoppers', 'search', search] as const,
    queryFn: () => unwrap(api.GET('/v1/admin/shoppers', { params: { query: search } })),
    staleTime: 0,
  });

/** Keyed by whether a grant is held, so opening the details reads again with it. */
export const shopperQuery = (shopperId: string, open: boolean) =>
  queryOptions({
    queryKey: ['admin', 'shoppers', 'one', shopperId, open ? 'open' : 'masked'] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/admin/shoppers/{shopperId}', {
          params: { path: { shopperId } },
          headers: grantHeader(shopperId),
        }),
      ),
    staleTime: 0,
    gcTime: open ? 0 : 5 * 60_000,
  });

/** The shopper's orders across stores (gap 84): with a grant only (AUTH-005 without). */
export const shopperOrdersQuery = (shopperId: string) =>
  queryOptions({
    queryKey: ['admin', 'shoppers', 'orders', shopperId] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/admin/shoppers/{shopperId}/orders', {
          params: { path: { shopperId } },
          headers: grantHeader(shopperId),
        }),
      ),
    staleTime: 0,
    gcTime: 0,
  });

export function useRequestAccess(shopperId: string) {
  return useMutation({
    mutationFn: (reason: string) =>
      unwrap(
        api.POST('/v1/admin/personal-data-access', {
          body: { subjectType: 'shopper', subjectId: shopperId, reason },
        }),
      ),
    onSuccess: (grant, reason) => {
      accessGrants.set(shopperId, { token: grant.grantToken, expiresAt: grant.expiresAt, reason });
    },
  });
}

export function useSuspend(shopperId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) =>
      unwrap(
        api.POST('/v1/admin/shoppers/{shopperId}/suspend', {
          params: { path: { shopperId } },
          body: { reason },
        }),
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'shoppers'] });
    },
  });
}
