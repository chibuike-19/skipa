// Only this file touches tour_progress.
import { sql } from 'drizzle-orm';

import { tourProgress } from '../../db/schema.ts';
import type { Tx } from '../../platform/db.ts';

export async function saveProgress(
  tx: Tx,
  row: {
    subjectType: 'device' | 'user';
    subjectId: string;
    tourKey: string;
    status: 'seen' | 'skipped' | 'completed';
    stepReached: number;
    now: Date;
  },
) {
  const { now, ...values } = row;
  await tx
    .insert(tourProgress)
    .values({ ...values, updatedAt: now })
    .onConflictDoUpdate({
      target: [tourProgress.subjectId, tourProgress.subjectType, tourProgress.tourKey],
      set: {
        status: sql`excluded.status`,
        stepReached: sql`excluded.step_reached`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
}
