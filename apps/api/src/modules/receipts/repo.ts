// Only this file touches the receipts tables: receipts, receipt_deliveries (and the receipt
// counter in branch_counters).
import { eq, sql } from 'drizzle-orm';

import { receipts } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

/** Gap-free per-branch receipt numbers (LK-04822), locked until the transaction ends. */
export async function nextReceiptNumber(tx: Tx, branchId: string): Promise<number> {
  const result = await tx.execute<{ value: string }>(sql`
    INSERT INTO branch_counters (branch_id, counter, next_value) VALUES (${branchId}, 'receipt', 2)
    ON CONFLICT (branch_id, counter)
      DO UPDATE SET next_value = branch_counters.next_value + 1
    RETURNING next_value - 1 AS value`);
  const row = result.rows[0];
  if (!row) throw new Error('receipt counter returned no row');
  return Number(row.value);
}

export async function insertReceipt(
  tx: Tx,
  row: {
    id: string;
    orderId: string;
    organisationId: string;
    branchId: string;
    receiptNumber: string;
    issuedAt: Date;
    exitTokenId: string;
    exitValidUntil: Date;
    disputeEvidence: unknown;
  },
) {
  await tx.insert(receipts).values(row);
}

export async function receiptOfOrder(tx: Tx, orderId: string) {
  const [row] = await tx
    .select({ id: receipts.id, receiptNumber: receipts.receiptNumber })
    .from(receipts)
    .where(eq(receipts.orderId, orderId));
  return row;
}
