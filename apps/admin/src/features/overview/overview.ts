// Overview data (SA-02, SA-06): GET /v1/admin/overview for the platform's live totals and needs
// action, and the store list for "Stores right now". The `platform` stream tells the page that
// something changed and it refetches; polling every 15 s stands in while the stream is down.
import { subscribeRealtime, unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { api } from '../../api.ts';

export type LiveSnapshot = Schema<'LiveSnapshot'>;
export type Alert = Schema<'Alert'>;
export type Organisation = Schema<'Organisation'>;
export type OverviewOrganisation = Schema<'OverviewOrganisation'>;

export const overviewQuery = queryOptions({
  queryKey: ['admin', 'overview'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/overview')),
  staleTime: 0,
  // The platform channel carries alerts and switches, not every sale: totals refresh as well.
  refetchInterval: 30_000,
});

/** Every store, newest first (the API's order); one page holds the pilot's handful. */
export const organisationsQuery = queryOptions({
  queryKey: ['admin', 'organisations', 'all'] as const,
  queryFn: () => unwrap(api.GET('/v1/admin/organisations')),
  staleTime: 30_000,
});

export const OVERVIEW_POLL_MS = 15_000;

/** Overview, the store list and the bell stay current while the page is open. */
export function useOverviewUpdates(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const refresh = () => {
      for (const queryKey of [
        overviewQuery.queryKey,
        ['admin', 'alerts'],
        ['admin', 'organisations'],
      ])
        void queryClient.invalidateQueries({ queryKey });
    };
    const subscription = subscribeRealtime({
      baseUrl: import.meta.env.VITE_API_URL,
      channels: ['platform'],
      onEvent: refresh,
      poll: refresh,
      pollIntervalMs: OVERVIEW_POLL_MS,
      // The API only sends platform.switched on this channel so far.
      alwaysPoll: true,
    });
    return () => {
      subscription.close();
    };
  }, [queryClient]);
}

/** Stores counted as live: on the pilot or live, not onboarding, paused or ended. */
export const isLive = (o: Organisation): boolean => o.status === 'live' || o.status === 'pilot';
