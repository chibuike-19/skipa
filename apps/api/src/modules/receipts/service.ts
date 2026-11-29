// Receipts (SH-18–24, PY-06). A receipt is issued in the same transaction that marks the order
// Paid, never otherwise: no verified payment, no receipt (PY-02). It carries the exit token's id
// (the signed QR is built from it on read, SKP-18) and the evidence a chargeback needs.
import { randomUUID } from 'node:crypto';

import type { Database, Tx } from '../../platform/db.ts';
import { uuidv7 } from '../../platform/ids.ts';
import * as repo from './repo.ts';

export interface DisputeEvidence {
  orderNumber: string;
  reference: string;
  amountKobo: number;
  paidAt: string;
  channel: string | null;
  cardBin: string | null;
  cardLast4: string | null;
  items: { name: string; quantity: number; unitPriceKobo: number; lineTotalKobo: number }[];
}

export class ReceiptsService {
  private readonly db: Database;

  constructor(deps: { db: Database }) {
    this.db = deps.db;
  }

  async issue(
    tx: Tx,
    order: {
      id: string;
      organisationId: string;
      branchId: string;
      branchCode: string;
      exitValidUntil: Date;
    },
    evidence: DisputeEvidence,
    now: Date,
  ) {
    const number = await repo.nextReceiptNumber(tx, order.branchId);
    const receipt = {
      id: uuidv7(now.getTime()),
      receiptNumber: `${order.branchCode}-${String(number).padStart(5, '0')}`,
      exitTokenId: randomUUID(),
    };
    await repo.insertReceipt(tx, {
      ...receipt,
      orderId: order.id,
      organisationId: order.organisationId,
      branchId: order.branchId,
      issuedAt: now,
      exitValidUntil: order.exitValidUntil,
      disputeEvidence: evidence,
    });
    return receipt;
  }

  async receiptIdOf(orderId: string): Promise<string | null> {
    const row = await this.db.withPlatformTx((tx) => repo.receiptOfOrder(tx, orderId));
    return row?.id ?? null;
  }
}
