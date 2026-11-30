// Receipts on the phone (SH-F05, brief §10 "network-first, Dexie fallback"): saved the moment they
// arrive, so the exit QR opens with no signal at the exit.
import { unwrap, type Schema } from '@skipa/api-client';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../../api.ts';
import { shopDb } from '../scan/shop-db.ts';

export type Receipt = Schema<'Receipt'>;

export interface LoadedReceipt {
  receipt: Receipt;
  /** Set when the API couldn't be reached and this is the copy on the phone. */
  savedAt: string | null;
}

export async function saveReceipt(receipt: Receipt): Promise<void> {
  await shopDb()
    .receipts.put({
      id: receipt.id,
      orderId: receipt.orderId,
      savedAt: new Date().toISOString(),
      receipt,
    })
    .catch(() => undefined);
}

export async function loadReceipt(receiptId: string): Promise<LoadedReceipt> {
  try {
    const receipt = await unwrap(
      api.GET('/v1/receipts/{receiptId}', { params: { path: { receiptId } } }),
    );
    await saveReceipt(receipt);
    return { receipt, savedAt: null };
  } catch (error) {
    const saved = await shopDb()
      .receipts.get(receiptId)
      .catch(() => undefined);
    if (saved === undefined) throw error;
    return { receipt: saved.receipt, savedAt: saved.savedAt };
  }
}

export const receiptQuery = (receiptId: string) =>
  queryOptions({
    queryKey: ['receipt', receiptId],
    queryFn: () => loadReceipt(receiptId),
    networkMode: 'always',
    // While the code is valid, check now and then whether it was used at the exit.
    refetchInterval: (q) => {
      const r = q.state.data?.receipt;
      return r !== undefined && r.exit.status === 'valid' && navigator.onLine ? 15_000 : false;
    },
  });
