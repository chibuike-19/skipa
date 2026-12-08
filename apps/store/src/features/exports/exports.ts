// Exports (SD-05): ask the API for a dataset as CSV, follow it while it is built, then download it.
// Every export goes through the API and is in the store's audit log (RB-07); the file's link works
// for 24 hours.
import { idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { addWatDays, watDate } from '@skipa/domain/time';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';

export type Export = Schema<'Export'>;
export type StoreDataset =
  | 'receipts'
  | 'exit_checks'
  | 'refunds'
  | 'disputes'
  | 'support_tickets'
  | 'reconciliation'
  | 'audit_log'
  | 'shoppers';

export const EXPORT_PERIODS = ['today', 'week', 'month', 'all'] as const;
export type ExportPeriod = (typeof EXPORT_PERIODS)[number];

/** WAT dates for a period (all: no dates). */
export function exportRange(period: ExportPeriod, now: Date): { from?: string; to?: string } {
  const today = watDate(now);
  switch (period) {
    case 'today':
      return { from: today, to: today };
    case 'week':
      return { from: addWatDays(today, -6), to: today };
    case 'month':
      return { from: addWatDays(today, -29), to: today };
    case 'all':
      return {};
  }
}

export interface ExportInput {
  dataset: StoreDataset;
  from?: string;
  to?: string;
  branchId: string | null;
}

/** One Idempotency-Key per export asked for, kept across retries of the same request. */
export function useCreateExport() {
  const key = useRef(crypto.randomUUID());
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ExportInput) =>
      unwrap(
        api.POST('/v1/store/exports', {
          params: { header: idempotencyHeader(key.current) },
          body: {
            dataset: input.dataset,
            format: 'csv',
            filters: {
              ...(input.from === undefined ? {} : { from: input.from }),
              ...(input.to === undefined ? {} : { to: input.to }),
              ...(input.branchId === null ? {} : { branchId: input.branchId }),
            } as Record<string, never>,
          },
        }),
      ),
    onSuccess: () => {
      key.current = crypto.randomUUID();
      // Every export is in the audit log (Data and privacy · Exports).
      void queryClient.invalidateQueries({ queryKey: ['store', 'privacy', 'audit'] });
      void queryClient.invalidateQueries({ queryKey: ['store', 'exports', 'list'] });
    },
  });
}

const settled = (e: Export | undefined) =>
  e !== undefined && (e.status === 'ready' || e.status === 'failed' || e.status === 'expired');

/** The export while it is built: checked every second until it is ready, failed or expired. */
export const exportQuery = (id: string) =>
  queryOptions({
    queryKey: ['store', 'exports', id],
    queryFn: () =>
      unwrap(api.GET('/v1/store/exports/{exportId}', { params: { path: { exportId: id } } })),
    refetchInterval: (query) => (settled(query.state.data) ? false : 1_000),
  });

/**
 * Download through the API client (session cookie, request ID; an expired link is an error to
 * show, not a page of JSON), then save the file under the API's name.
 */
export function useDownloadExport() {
  return useMutation({
    mutationFn: async (id: string) => {
      let disposition = '';
      const blob = await unwrap(
        api
          .GET('/v1/exports/{exportId}/download', {
            params: { path: { exportId: id } },
            parseAs: 'blob',
          })
          .then((result) => {
            disposition = result.response.headers.get('content-disposition') ?? '';
            return result;
          }),
      );
      const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'skipa-export.csv';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return name;
    },
  });
}
