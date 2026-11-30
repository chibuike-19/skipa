// What a shopping visit keeps on the phone (brief §10, ADR-11): the branch's catalogue for offline
// scanning, the cart (saved 24 h per branch, IR-13) and the unknown-barcode outbox. One IndexedDB
// database, opened on first use, so Dexie loads with the store screens and not with Skipa home.
import type { Schema } from '@skipa/api-client';
import { Dexie, type Table } from 'dexie';

import type { CartLine } from '../cart/cart-model.ts';

export type ProductStatus =
  'available' | 'till_only' | 'category_off' | 'price_updating' | 'not_ready';

export interface StoredProduct {
  branchId: string;
  /** barcodeKey(barcode): digits, UPC-A as EAN-13. */
  key: string;
  id: string;
  barcode: string;
  name: string;
  priceKobo: number;
  categoryId: string;
  status: ProductStatus;
}

export interface StoredCatalogue {
  branchId: string;
  version: number;
  generatedAt: string;
  /** When this phone last had it confirmed by the API (Eng notes: "uses the last sync time"). */
  syncedAt: string;
  categories: { id: string; name: string; active: boolean }[];
}

export interface StoredCart {
  sessionId: string;
  branchId: string;
  /** Entrance QR, so a timed-out visit can check in again (SH-03). */
  qrCode: string | null;
  lines: CartLine[];
  updatedAt: string;
}

export interface UnknownBarcodeItem {
  clientEventId: string;
  barcode: string;
  reason: 'not_found' | 'category_off' | 'till_only' | 'price_stale' | 'missing_weight';
  typed: boolean;
  scannedAt: string;
}

export interface QueuedUnknown {
  seq?: number;
  clientEventId: string;
  sessionId: string;
  item: UnknownBarcodeItem;
}

/** A receipt as the API sent it, so it opens with no signal at the exit (SH-F05). */
export interface StoredReceipt {
  id: string;
  orderId: string;
  savedAt: string;
  receipt: Schema<'Receipt'>;
}

/** A rating, refund request or support message made offline, sent when back online (brief §10). */
export interface QueuedMutation {
  seq?: number;
  /** The request's own ID: clientRequestId / clientMessageId, or a UUID for ratings. */
  id: string;
  kind: 'rating' | 'refund' | 'ticket' | 'message';
  /** What it is for: the receipt (rating, refund), the ticket (message) or the branch (ticket). */
  receiptId: string;
  body: unknown;
  /** Refunds, tickets and messages are idempotent: the same key on every send. */
  idempotencyKey?: string;
  queuedAt: string;
}

class ShopDb extends Dexie {
  mutations!: Table<QueuedMutation, number>;
  products!: Table<StoredProduct, [string, string]>;
  receipts!: Table<StoredReceipt, string>;
  catalogues!: Table<StoredCatalogue, string>;
  carts!: Table<StoredCart, string>;
  unknowns!: Table<QueuedUnknown, number>;
  constructor() {
    super('skipa-shop');
    this.version(1).stores({
      products: '[branchId+key], branchId',
      catalogues: 'branchId',
      carts: 'sessionId, branchId, updatedAt',
      unknowns: '++seq, &clientEventId',
    });
    this.version(2).stores({ receipts: 'id, orderId' });
    this.version(3).stores({ mutations: '++seq, &id, receiptId' });
  }
}

let db: ShopDb | undefined;

export function shopDb(): ShopDb {
  db ??= new ShopDb();
  return db;
}

/** Tests only: empty every table. */
export async function clearShopDb(): Promise<void> {
  const d = shopDb();
  await Promise.all([
    d.products.clear(),
    d.catalogues.clear(),
    d.carts.clear(),
    d.unknowns.clear(),
    d.receipts.clear(),
    d.mutations.clear(),
  ]);
}
