// Support data (SD-Support, HP-08–13): the inbox for the branch in view (or all of head office's
// branches), a ticket with its messages, and what the store can do: reply, add an internal note,
// change the status, escalate to Skipa, refund the order in full. Every write carries an
// Idempotency-Key where the contract asks for one; messages also carry a client ID (replays are
// harmless).
import { idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import { api } from '../../api.ts';

export type Ticket = Schema<'Ticket'>;
export type TicketMessage = Schema<'TicketMessage'>;
export type TicketStatus = Ticket['status'];

const MAX_PAGES = 20;

export const inboxQuery = (branchId: string | null) =>
  queryOptions({
    queryKey: ['store', 'support', 'inbox', branchId ?? 'all'] as const,
    queryFn: async () => {
      const all: Ticket[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: Schema<'PageTicket'> = await unwrap(
          api.GET('/v1/store/support/tickets', {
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

export const ticketQuery = (ticketId: string) =>
  queryOptions({
    queryKey: ['store', 'support', 'ticket', ticketId] as const,
    queryFn: () =>
      unwrap(api.GET('/v1/store/support/tickets/{ticketId}', { params: { path: { ticketId } } })),
    staleTime: 0,
  });

export const messagesQuery = (ticketId: string) =>
  queryOptions({
    queryKey: ['store', 'support', 'messages', ticketId] as const,
    queryFn: () =>
      unwrap(
        api.GET('/v1/support/tickets/{ticketId}/messages', { params: { path: { ticketId } } }),
      ),
    staleTime: 0,
  });

/** HP-12: no first reply by the due time, and not resolved. */
export function isLate(ticket: Ticket, now: Date): boolean {
  if (ticket.firstReplyDueAt === undefined || ticket.status === 'resolved') return false;
  // Without the reply time (an older API), a ticket still New past its due time is late.
  const replied =
    ticket.firstRepliedAt === undefined ? ticket.status !== 'new' : ticket.firstRepliedAt !== null;
  return !replied && Date.parse(ticket.firstReplyDueAt) < now.getTime();
}

/** Minutes from opening to the first reply, when it came after the target, else null. */
export function lateReply(ticket: Ticket): number | null {
  const replied = ticket.firstRepliedAt;
  const due = ticket.firstReplyDueAt;
  if (typeof replied !== 'string' || due === undefined) return null;
  if (Date.parse(replied) <= Date.parse(due)) return null;
  return Math.round((Date.parse(replied) - Date.parse(ticket.createdAt)) / 60_000);
}

// ---------- the HP-08 snapshot ----------
// `TicketContext` lists the snapshot's keys (order, payments, chatTranscript, appVersion,
// recentRequestIds) but still allows others, so each field is read with a check and anything
// unexpected is left out.

export interface TicketContext {
  order: {
    orderNumber: string | null;
    receiptNumber: string | null;
    status: string | null;
    totalKobo: number | null;
    itemCount: number | null;
    paidAt: string | null;
    payments: number | null;
    refund: { status: string; amountKobo: number | null } | null;
  } | null;
  appVersion: string | null;
  chatMessages: number | null;
  requestIds: string[];
}

const rec = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function readContext(context: unknown): TicketContext {
  const c = rec(context) ?? {};
  const o = rec(c.order);
  const refund = o === null ? null : rec(o.refund);
  const refundStatus = refund === null ? null : str(refund.status);
  return {
    order:
      o === null
        ? null
        : {
            orderNumber: str(o.orderNumber),
            receiptNumber: str(o.receiptNumber),
            status: str(o.status),
            totalKobo: num(o.totalKobo),
            itemCount: num(o.itemCount),
            paidAt: str(o.paidAt),
            payments: Array.isArray(o.payments) ? o.payments.length : null,
            refund:
              refund === null || refundStatus === null
                ? null
                : { status: refundStatus, amountKobo: num(refund.amountKobo) },
          },
    appVersion: str(c.appVersion),
    chatMessages: Array.isArray(c.chatTranscript) ? c.chatTranscript.length : null,
    requestIds: Array.isArray(c.recentRequestIds)
      ? c.recentRequestIds.filter((r): r is string => typeof r === 'string')
      : [],
  };
}

// ---------- actions ----------

const refresh = (queryClient: ReturnType<typeof useQueryClient>) => {
  for (const queryKey of [
    ['store', 'support'],
    ['store', 'alerts'],
    ['store', 'live'],
  ])
    void queryClient.invalidateQueries({ queryKey });
};

/** A reply or internal note; a new client ID (and key) after each one is sent. */
export function useSendMessage(ticketId: string) {
  const queryClient = useQueryClient();
  const ids = useRef({ client: crypto.randomUUID(), key: crypto.randomUUID() });
  return useMutation({
    mutationFn: (input: { body: string; internal: boolean }) =>
      unwrap(
        api.POST('/v1/support/tickets/{ticketId}/messages', {
          params: { path: { ticketId }, header: idempotencyHeader(ids.current.key) },
          body: {
            body: input.body,
            clientMessageId: ids.current.client,
            ...(input.internal ? { internalNote: true } : {}),
          },
        }),
      ),
    onSuccess: () => {
      ids.current = { client: crypto.randomUUID(), key: crypto.randomUUID() };
    },
    onSettled: () => {
      refresh(queryClient);
    },
  });
}

export function useSetStatus(ticketId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (status: Exclude<TicketStatus, 'new'>) =>
      unwrap(
        api.PATCH('/v1/store/support/tickets/{ticketId}', {
          params: { path: { ticketId } },
          body: { status },
        }),
      ),
    onSettled: () => {
      refresh(queryClient);
    },
  });
}

/** Escalate to Skipa with what went wrong and an optional note (both go to Skipa only). */
export function useEscalate(ticketId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { reason: string; note: string }) =>
      unwrap(
        api.POST('/v1/store/support/tickets/{ticketId}/escalate', {
          params: { path: { ticketId } },
          body: { reason: input.reason, ...(input.note === '' ? {} : { note: input.note }) },
        }),
      ),
    onSettled: () => {
      refresh(queryClient);
    },
  });
}

export type RefundReason = Schema<'StoreRefundCreate'>['reason'];

/** Refund the ticket's order in full (HP-11); one key for the dialog's life. */
export function useStoreRefund() {
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  return useMutation({
    mutationFn: (input: { orderId: string; reason: RefundReason; note: string }) =>
      unwrap(
        api.POST('/v1/store/refunds', {
          params: { header: idempotencyHeader(key.current) },
          body: {
            orderId: input.orderId,
            reason: input.reason,
            ...(input.note === '' ? {} : { note: input.note }),
          },
        }),
      ),
    onSettled: () => {
      refresh(queryClient);
      void queryClient.invalidateQueries({ queryKey: ['store', 'refunds'] });
    },
  });
}
