// Ratings, refund requests and support messages made with no signal (brief §10 outbox): kept in
// IndexedDB and sent when the phone is back online or the app opens (iOS has no Background Sync).
// Refunds, tickets and messages carry their client ID and Idempotency-Key, so a request sent twice
// is created once.
import { ApiError, idempotencyHeader, unwrap, type Schema } from '@skipa/api-client';

import { api } from '../../api.ts';
import { shopDb, type QueuedMutation } from '../scan/shop-db.ts';

export const MUTATIONS_WAITING = 'skipa.mutationsWaiting';

function markWaiting(waiting: boolean): void {
  try {
    if (waiting) localStorage.setItem(MUTATIONS_WAITING, '1');
    else localStorage.removeItem(MUTATIONS_WAITING);
  } catch {
    // ignore: the next flush still finds the rows
  }
}

export async function queueRating(receiptId: string, body: Schema<'Rating'>): Promise<void> {
  await shopDb().mutations.put({
    id: crypto.randomUUID(),
    kind: 'rating',
    receiptId,
    body,
    queuedAt: new Date().toISOString(),
  });
  markWaiting(true);
}

export async function queueRefund(
  receiptId: string,
  body: Schema<'RefundRequest'>,
  idempotencyKey: string,
): Promise<void> {
  await shopDb().mutations.put({
    id: body.clientRequestId,
    kind: 'refund',
    receiptId,
    body,
    idempotencyKey,
    queuedAt: new Date().toISOString(),
  });
  markWaiting(true);
}

export async function queueTicket(
  body: Schema<'TicketCreate'>,
  idempotencyKey: string,
): Promise<void> {
  await shopDb().mutations.put({
    id: body.clientRequestId,
    kind: 'ticket',
    receiptId: body.branchId,
    body,
    idempotencyKey,
    queuedAt: new Date().toISOString(),
  });
  markWaiting(true);
}

export async function queueMessage(
  ticketId: string,
  body: Schema<'MessageCreate'>,
  idempotencyKey: string,
): Promise<void> {
  await shopDb().mutations.put({
    id: body.clientMessageId,
    kind: 'message',
    receiptId: ticketId,
    body,
    idempotencyKey,
    queuedAt: new Date().toISOString(),
  });
  markWaiting(true);
}

/** Replies to a ticket still waiting to send, for the thread to show. */
export async function waitingMessages(ticketId: string): Promise<Schema<'MessageCreate'>[]> {
  const rows = await shopDb().mutations.where('receiptId').equals(ticketId).toArray();
  return rows.filter((r) => r.kind === 'message').map((r) => r.body as Schema<'MessageCreate'>);
}

export async function waitingRefund(receiptId: string): Promise<boolean> {
  const rows = await shopDb().mutations.where('receiptId').equals(receiptId).toArray();
  return rows.some((r) => r.kind === 'refund');
}

async function send(m: QueuedMutation): Promise<void> {
  const key = idempotencyHeader(m.idempotencyKey ?? m.id);
  if (m.kind === 'ticket') {
    await unwrap(
      api.POST('/v1/support/tickets', {
        params: { header: key },
        body: m.body as Schema<'TicketCreate'>,
      }),
    );
    return;
  }
  if (m.kind === 'message') {
    await unwrap(
      api.POST('/v1/support/tickets/{ticketId}/messages', {
        params: { path: { ticketId: m.receiptId }, header: key },
        body: m.body as Schema<'MessageCreate'>,
      }),
    );
    return;
  }
  const params = { path: { receiptId: m.receiptId } };
  if (m.kind === 'rating')
    await unwrap(
      api.POST('/v1/receipts/{receiptId}/rating', { params, body: m.body as Schema<'Rating'> }),
    );
  else
    await unwrap(
      api.POST('/v1/receipts/{receiptId}/refund-requests', {
        params: { ...params, header: key },
        body: m.body as Schema<'RefundRequest'>,
      }),
    );
}

let queue: Promise<void> = Promise.resolve();

/** Send what is waiting, oldest first. Network and server failures keep the row for next time. */
export function flushMutations(): Promise<void> {
  queue = queue.then(sendWaiting, sendWaiting);
  return queue;
}

async function sendWaiting(): Promise<void> {
  const db = shopDb();
  for (const m of await db.mutations.orderBy('seq').toArray()) {
    try {
      await send(m);
    } catch (error) {
      const permanent =
        error instanceof ApiError &&
        error.status !== null &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 429;
      if (!permanent) break;
    }
    if (m.seq !== undefined) await db.mutations.delete(m.seq);
  }
  markWaiting((await db.mutations.count()) > 0);
}
