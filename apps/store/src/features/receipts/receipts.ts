// Receipts (SD-05, SD-02, CS-01): the list, newest first and paged by cursor, filtered as the API
// allows (search by the start of a receipt number, order number or Paystack reference; channel;
// status; amount; WAT days); and one receipt's trace.
import { unwrap, type Schema } from '@skipa/api-client';
import { addWatDays, watDate } from '@skipa/domain/time';
import type { Status } from '@skipa/ui';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type ReceiptRow = Schema<'ReceiptListItem'>;
export type ReceiptTrace = Schema<'ReceiptTrace'>;
export type ReceiptStatus = ReceiptRow['status'];

export const PERIODS = ['today', 'week', 'month', 'all'] as const;
export type Period = (typeof PERIODS)[number];
export const CHANNELS = ['card', 'transfer', 'ussd'] as const;

export interface ReceiptFilter {
  branchId: string | null;
  period: Period;
  q?: string;
  channel?: string;
  status?: ReceiptStatus;
  minKobo?: number;
  maxKobo?: number;
}

/** The WAT days a period covers ("today" is from the start of today). */
export function periodRange(period: Period, now: Date): { from?: string; to?: string } {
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

const KEY = ['store', 'receipts'] as const;

export const receiptsQuery = (filter: ReceiptFilter) =>
  infiniteQueryOptions({
    queryKey: [...KEY, 'list', filter],
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/store/receipts', {
          params: {
            query: {
              ...(filter.branchId === null ? {} : { branchId: filter.branchId }),
              ...periodRange(filter.period, new Date()),
              ...(filter.q === undefined ? {} : { q: filter.q }),
              ...(filter.channel === undefined ? {} : { channel: filter.channel }),
              ...(filter.status === undefined ? {} : { status: filter.status }),
              ...(filter.minKobo === undefined ? {} : { minKobo: filter.minKobo }),
              ...(filter.maxKobo === undefined ? {} : { maxKobo: filter.maxKobo }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });

export const receiptQuery = (receiptId: string) =>
  queryOptions({
    queryKey: [...KEY, 'trace', receiptId],
    queryFn: () =>
      unwrap(api.GET('/v1/store/receipts/{receiptId}', { params: { path: { receiptId } } })),
    staleTime: 0,
  });

/** The status chip for an order status (the canvas's StatusChip kinds). */
export const STATUS_CHIP: Record<ReceiptStatus, Status> = {
  created: 'created',
  pending: 'pending',
  paid: 'paid',
  failed: 'failed',
  exited: 'exited',
  refund_requested: 'refund-requested',
  awaiting_head_office: 'refund-pending-ho',
  refunded: 'refunded',
  partially_refunded: 'part-refunded',
  disputed: 'disputed',
  chargeback_won: 'chargeback-won',
  chargeback_lost: 'chargeback-lost',
};

export const RECEIPT_STATUSES = Object.keys(STATUS_CHIP) as ReceiptStatus[];
