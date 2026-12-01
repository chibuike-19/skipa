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

/** Keeps Live view and the alert bell current while the page is open. */
export function useLiveUpdates(channel: string | null): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (channel === null) return;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['store', 'live'] });
      void queryClient.invalidateQueries({ queryKey: ['store', 'alerts'] });
    };
    const subscription = subscribeRealtime({
      baseUrl: import.meta.env.VITE_API_URL,
      channels: [channel],
      onEvent: (event) => {
        if (LIVE_EVENTS.has(event.type)) refresh();
      },
      poll: refresh,
      pollIntervalMs: LIVE_POLL_MS,
    });
    return () => {
      subscription.close();
    };
  }, [channel, queryClient]);
}
