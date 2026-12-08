// Reconciliation (SD-Recon, PO-05–09, 12.3, 12.4): each day's three-way match, the items that
// don't match, the payout report, the Skipa till's shift close, and the POS connection and files.
// The figures are the API's; the dashboard never adds money up itself.
import { unwrap, type Schema } from '@skipa/api-client';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../../api.ts';

export type ReconDay = Schema<'ReconDay'>;
export type ReconItem = Schema<'ReconItem'>;
export type PayoutReport = Schema<'PayoutReport'>;
export type ShiftClose = Schema<'ShiftClose'>;
export type PosFile = Schema<'PosFile'>;

const KEY = ['store', 'recon'] as const;

export type ReconSummary = Schema<'ReconSummary'>;

/** The last 30 days' first-time match and this month's Skipa fees (gap 44). */
export const summaryQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: [...KEY, 'summary', branchId ?? 'all'],
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/reconciliation/summary', {
          params: { query: branchId === null ? {} : { branchId } },
        }),
      ),
    staleTime: 60_000,
  });

export const daysQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: [...KEY, 'days', branchId ?? 'all'],
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/reconciliation/days', {
          params: { query: branchId === null ? {} : { branchId } },
        }),
      ),
    staleTime: 0,
  });

export const itemsQuery = (filter: { date?: string; status: 'open' | 'resolved' }) =>
  infiniteQueryOptions({
    queryKey: [...KEY, 'items', filter],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/reconciliation/items', {
          params: {
            query: {
              status: filter.status,
              ...(filter.date === undefined ? {} : { date: filter.date }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });

export const payoutQuery = (date: string) =>
  queryOptions({
    queryKey: [...KEY, 'payout', date],
    queryFn: () => unwrap(api.GET('/v1/store/payouts/{date}', { params: { path: { date } } })),
    staleTime: 0,
    retry: false,
  });

export const shiftCloseQuery = (date: string, branchId: string) =>
  queryOptions({
    queryKey: [...KEY, 'shift', date, branchId],
    queryFn: () =>
      unwrap(
        api.GET('/v1/store/shift-close/{date}', {
          params: { path: { date }, query: { branchId } },
        }),
      ),
    staleTime: 0,
  });

export const posHealthQuery = () =>
  queryOptions({
    queryKey: [...KEY, 'pos-health'],
    queryFn: () => unwrap(api.GET('/v1/store/pos/health')),
    staleTime: 0,
  });

export const posFilesQuery = () =>
  queryOptions({
    queryKey: [...KEY, 'pos-files'],
    queryFn: () => unwrap(api.GET('/v1/store/pos/files')),
    staleTime: 0,
  });

/** Causes the POS fixes when the posting is sent again (recon/service.ts RETRYABLE). */
export const RETRYABLE = new Set(['pos_missing', 'refund_not_posted']);
export const REASON_MIN = 10;

/** Save a file the browser holds under a name. */
function saveFile(blob: Blob, name: string): void {
  if (typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

export type ReconAction =
  | { kind: 'resolve'; itemId: string; reason: string }
  | { kind: 'retry'; itemId: string }
  | { kind: 'download'; file: PosFile; name: string }
  | { kind: 'confirm'; fileId: string };

export function useReconAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: ReconAction): Promise<void> => {
      switch (action.kind) {
        case 'resolve':
          await unwrap(
            api.POST('/v1/store/reconciliation/items/{itemId}/resolve', {
              params: { path: { itemId: action.itemId } },
              body: { reason: action.reason },
            }),
          );
          return;
        case 'retry':
          await unwrap(
            api.POST('/v1/store/reconciliation/items/{itemId}/retry', {
              params: { path: { itemId: action.itemId } },
            }),
          );
          return;
        case 'download': {
          const blob = await unwrap(
            api.GET('/v1/store/pos/files/{fileId}/download', {
              params: { path: { fileId: action.file.id } },
              parseAs: 'blob',
            }),
          );
          saveFile(blob, action.name);
          return;
        }
        case 'confirm':
          await unwrap(
            api.POST('/v1/store/pos/files/{fileId}/confirm', {
              params: { path: { fileId: action.fileId } },
            }),
          );
          return;
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}
