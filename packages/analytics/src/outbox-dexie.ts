// The analytics outbox on the phone (AD §9.2, brief §10): events survive closing the app and
// going offline, and leave in the order they happened. Loaded after first paint, so Dexie is not
// in the shopper's first-load budget.
import { Dexie, type EntityTable } from 'dexie';

import type { ClientEvent, Outbox } from './track.ts';

interface Row {
  clientEventId: string;
  /** Insertion order: occurredAt can tie, and phones' clocks jump. */
  seq?: number;
  event: ClientEvent;
}

class AnalyticsDb extends Dexie {
  outbox!: EntityTable<Row, 'seq'>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ outbox: '++seq, &clientEventId' });
  }
}

/** Oldest events are dropped beyond this, so a phone offline for weeks can't fill its storage. */
export const OUTBOX_LIMIT = 2_000;

export function dexieOutbox(dbName = 'skipa-analytics'): Outbox {
  const db = new AnalyticsDb(dbName);
  return {
    async add(event) {
      await db.outbox.put({ clientEventId: event.clientEventId, event });
      const extra = (await db.outbox.count()) - OUTBOX_LIMIT;
      if (extra > 0) {
        const oldest = await db.outbox.orderBy('seq').limit(extra).primaryKeys();
        await db.outbox.bulkDelete(oldest);
      }
    },
    async peek(limit) {
      const rows = await db.outbox.orderBy('seq').limit(limit).toArray();
      return rows.map((r) => r.event);
    },
    async remove(ids) {
      await db.outbox
        .where('clientEventId')
        .anyOf([...ids])
        .delete();
    },
    count: () => db.outbox.count(),
  };
}
