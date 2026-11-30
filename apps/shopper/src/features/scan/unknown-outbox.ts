// Unknown and not-included barcodes for the store (SH-12, SH-13, brief §10 outbox): queued on the
// phone with a client UUID, sent in batches when online, kept through failures. The API keys them
// by clientEventId, so a batch sent twice is harmless. A flag in localStorage says something is
// waiting, so app start-up only loads this (and Dexie) when there is.
import { ApiError, unwrap } from '@skipa/api-client';

import { api } from '../../api.ts';
import { shopDb, type UnknownBarcodeItem } from './shop-db.ts';

const WAITING = 'skipa.unknownBarcodesWaiting';

function markWaiting(waiting: boolean): void {
  try {
    if (waiting) localStorage.setItem(WAITING, '1');
    else localStorage.removeItem(WAITING);
  } catch {
    // ignore: the next scan screen flushes anyway
  }
}

export function unknownBarcodesWaiting(): boolean {
  try {
    return localStorage.getItem(WAITING) === '1';
  } catch {
    return false;
  }
}

export async function queueUnknownBarcode(
  sessionId: string,
  item: Omit<UnknownBarcodeItem, 'clientEventId' | 'scannedAt'>,
  now = new Date(),
): Promise<void> {
  const clientEventId = crypto.randomUUID();
  await shopDb().unknowns.put({
    clientEventId,
    sessionId,
    item: { ...item, clientEventId, scannedAt: now.toISOString() },
  });
  markWaiting(true);
  if (navigator.onLine) void flushUnknownBarcodes().catch(() => undefined);
}

let queue: Promise<void> = Promise.resolve();

/**
 * Send everything waiting, one request per visit. Network and server failures keep the rows.
 * Calls run one after another, so an item queued during a send goes out in the next one.
 */
export function flushUnknownBarcodes(): Promise<void> {
  queue = queue.then(sendWaiting, sendWaiting);
  return queue;
}

async function sendWaiting(): Promise<void> {
  const db = shopDb();
  const rows = await db.unknowns.orderBy('seq').toArray();
  const bySession = Map.groupBy(rows, (r) => r.sessionId);
  for (const [sessionId, group] of bySession) {
    try {
      await unwrap(
        api.POST('/v1/sessions/{sessionId}/unknown-barcodes', {
          params: { path: { sessionId } },
          body: { items: group.map((r) => r.item) },
        }),
      );
    } catch (error) {
      // A 4xx won't succeed on retry (e.g. the visit is gone): drop it rather than block the queue.
      const permanent =
        error instanceof ApiError &&
        error.status !== null &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 429;
      if (!permanent) continue;
    }
    await db.unknowns.bulkDelete(group.flatMap((r) => (r.seq === undefined ? [] : [r.seq])));
  }
  markWaiting((await db.unknowns.count()) > 0);
}
