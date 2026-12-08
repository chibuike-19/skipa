// Refunds and chargebacks data (SD-Refunds, AD-07, PY-07–10): the open refunds for the branch in
// view (or all of head office's branches) and the chargebacks. Every page is fetched so the tab
// counts are true. Decisions and payment records carry an Idempotency-Key made when the dialog
// opens, so a retry can't act twice.
import { idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';

export type Refund = Schema<'Refund'>;
export type Dispute = Schema<'Dispute'>;
export type RefundPaymentRecord = Schema<'RefundPaymentRecord'>;

/** The statuses the tabs show: to decide, waiting for head office, to record. */
const OPEN = 'requested,awaiting_head_office,approved';
const MAX_PAGES = 20;

export const refundsQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'refunds', branchId ?? 'all'] as const,
    queryFn: async () => {
      const all: Refund[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: Schema<'PageRefund'> = await unwrap(
          api.GET('/v1/store/refunds', {
            params: {
              query: {
                status: OPEN,
                ...(branchId === null ? {} : { branchId }),
                ...(cursor === null ? {} : { cursor }),
              },
            },
          }),
        );
        all.push(...res.data);
        cursor = res.nextCursor;
        if (cursor === null) break;
      }
      return all;
    },
    staleTime: 0,
  });

/** Chargebacks for the branch in view, or all of head office's branches. */
export const disputesQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'disputes', branchId ?? 'all'] as const,
    queryFn: async () => {
      const all: Dispute[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: Schema<'PageDispute'> = await unwrap(
          api.GET('/v1/store/disputes', {
            params: {
              query: {
                ...(branchId === null ? {} : { branchId }),
                ...(cursor === null ? {} : { cursor }),
              },
            },
          }),
        );
        all.push(...res.data);
        cursor = res.nextCursor;
        if (cursor === null) break;
      }
      return all;
    },
    staleTime: 0,
  });

/** Oldest first: the longest wait at the top (SD-Refunds). */
export const oldestFirst = (a: Refund, b: Refund): number =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt);

export type RefundAction =
  | { kind: 'approve'; note?: string }
  | { kind: 'decline'; reason: string }
  | { kind: 'record'; record: RefundPaymentRecord };

/** One refund decision or payment record; `reset` starts a new decision with a new key. */
export function useRefundAction(refundId: string) {
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  const mutation = useMutation({
    mutationFn: (action: RefundAction) => {
      const params = { path: { refundId }, header: idempotencyHeader(key.current) };
      switch (action.kind) {
        case 'approve':
          return unwrap(
            api.POST('/v1/store/refunds/{refundId}/approve', {
              params,
              body: action.note === undefined ? {} : { note: action.note },
            }),
          );
        case 'decline':
          return unwrap(
            api.POST('/v1/store/refunds/{refundId}/decline', {
              params,
              body: { reason: action.reason },
            }),
          );
        case 'record':
          return unwrap(
            api.POST('/v1/store/refunds/{refundId}/payment', { params, body: action.record }),
          );
      }
    },
    onSettled: () => {
      for (const queryKey of [
        ['store', 'refunds'],
        ['store', 'alerts'],
        ['store', 'live'],
      ])
        void queryClient.invalidateQueries({ queryKey });
    },
  });
  return {
    mutation,
    reset: () => {
      key.current = crypto.randomUUID();
      mutation.reset();
    },
  };
}
