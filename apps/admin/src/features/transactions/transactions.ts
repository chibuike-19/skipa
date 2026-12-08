// Transactions (PRD 11.1, 11.3): every store's orders, newest first and paged by cursor, filtered as
// the API allows (the start of a receipt number, order number or Paystack reference; store; state;
// WAT days); and one order's whole life on one screen.
import { unwrap, type Schema } from '@skipa/api-client';
import { addWatDays, watDate } from '@skipa/domain/time';
import type { Status } from '@skipa/ui';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';

export type TransactionRow = Schema<'ReceiptListItem'>;
export type OrderTrace = Schema<'ReceiptTrace'>;
export type OrderStatus = TransactionRow['status'];

export const PERIODS = ['today', 'week', 'month', 'all'] as const;
export type Period = (typeof PERIODS)[number];

/** The API's channel filter: a transfer is `bank_transfer` there. */
export const CHANNELS = ['card', 'bank_transfer', 'ussd'] as const;
export type Channel = (typeof CHANNELS)[number];

export interface TransactionFilter {
  period: Period;
  q?: string;
  organisationId?: string;
  status?: OrderStatus;
  channel?: Channel;
}

/** The WAT days a period covers. */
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

export const transactionsQuery = (filter: TransactionFilter) =>
  infiniteQueryOptions({
    queryKey: ['admin', 'transactions', filter] as const,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/v1/admin/transactions', {
          params: {
            query: {
              ...periodRange(filter.period, new Date()),
              ...(filter.q === undefined ? {} : { q: filter.q }),
              ...(filter.organisationId === undefined
                ? {}
                : { organisationId: filter.organisationId }),
              ...(filter.status === undefined ? {} : { status: filter.status }),
              ...(filter.channel === undefined ? {} : { channel: filter.channel }),
              ...(pageParam === null ? {} : { cursor: pageParam }),
            },
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
  });

export const traceQuery = (orderId: string) =>
  queryOptions({
    queryKey: ['admin', 'trace', orderId] as const,
    queryFn: () =>
      unwrap(api.GET('/v1/admin/orders/{orderId}/trace', { params: { path: { orderId } } })),
    staleTime: 0,
  });

/** The status chip for an order status. */
export const STATUS_CHIP: Record<OrderStatus, Status> = {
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

export const ORDER_STATUSES = Object.keys(STATUS_CHIP) as OrderStatus[];
