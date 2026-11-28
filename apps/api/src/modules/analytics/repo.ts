// Only this file touches analytics.events.
import { events as analyticsEvents } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export type NewEvent = typeof analyticsEvents.$inferInsert;

export async function insertEvent(tx: Tx, row: NewEvent) {
  await tx.insert(analyticsEvents).values(row);
}
