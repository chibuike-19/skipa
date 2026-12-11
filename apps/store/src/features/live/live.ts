// Live view data (SD-01, SD-04, AD §8.2): GET /v1/store/live for the branch in view (or the
// organisation for head office's All branches), refreshed by the stream within seconds: the
// branch's (or organisation's) channel tells the page that something changed and the page
// refetches. Polling every 5 s stands in while the stream is down.
import { subscribeRealtime, unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { api } from '../../api.ts';

export type LiveSnapshot = Schema<'LiveSnapshot'>;
export type Alert = Schema<'Alert'>;
export type LiveBranch = NonNullable<LiveSnapshot['branches']>[number];
export type LiveShopper = Schema<'LiveShoppers'>['data'][number];
export type ActivityItem = Schema<'LiveActivity'>['data'][number];

export const liveQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'live', branchId ?? 'all'] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/live', {
          params: { query: branchId === null ? {} : { branchId } },
        }),
      ),
    staleTime: 0,
  });

/** Who is in the store now (SD-Live table): longest in store first, at most 100. */
export const shoppersNowQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'live', 'shoppers', branchId ?? 'all'] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/live/shoppers', {
          params: { query: branchId === null ? {} : { branchId } },
        }),
      ),
    staleTime: 0,
  });

/** Today's activity (SD-Live feed): the newest 50 since the start of today in Lagos. */
export const activityQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'live', 'activity', branchId ?? 'all'] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/live/activity', {
          params: { query: branchId === null ? {} : { branchId } },
        }),
      ),
    staleTime: 0,
  });

/** Events that change what Live view shows. */
const LIVE_EVENTS = new Set([
  'live.counters',
  'receipt.issued',
  'order.updated',
  'exit.check_recorded',
  'exit.device_status',
  'refund.updated',
  'ticket.updated',
  'alert.raised',
  'branch.status',
]);

export const LIVE_POLL_MS = 5_000;

/** The stream channel for the branch in view, or head office's organisation for all branches. */
export function storeChannel(
  branchId: string | null,
  organisationId: string | null | undefined,
): string | null {
  if (branchId !== null) return `branch:${branchId}`;
  return organisationId === null || organisationId === undefined ? null : `org:${organisationId}`;
}

const LIVE_KEYS = [['store', 'live']] as const;

/**
 * Keeps a page's data (Live view by default) and the alert bell current while the page is open:
 * refetched on the stream's events, and every 5 s.
 */
export function useLiveUpdates(
  channel: string | null,
  keys: readonly (readonly string[])[] = LIVE_KEYS,
): void {
  const queryClient = useQueryClient();
  const keyList = JSON.stringify(keys);
  useEffect(() => {
    if (channel === null) return;
    const queryKeys = JSON.parse(keyList) as string[][];
    const refresh = () => {
      for (const queryKey of [...queryKeys, ['store', 'alerts']])
        void queryClient.invalidateQueries({ queryKey });
    };
    const subscription = subscribeRealtime({
      baseUrl: import.meta.env.VITE_API_URL,
      channels: [channel],
      onEvent: (event) => {
        if (LIVE_EVENTS.has(event.type)) refresh();
      },
      poll: refresh,
      pollIntervalMs: LIVE_POLL_MS,
      // The API does not send live.counters or alert.raised yet.
      alwaysPoll: true,
    });
    return () => {
      subscription.close();
    };
  }, [channel, keyList, queryClient]);
}
