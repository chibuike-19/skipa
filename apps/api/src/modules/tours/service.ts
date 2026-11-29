// First-time tours (SH-31, SD-21, EX-12): where each person got to, so a tour is not shown again.
// Shopper tours belong to the device (guests have no account; AD §5 tour_progress device/user);
// staff tours belong to the staff user.
import type { Database } from '../../platform/db.ts';
import { AppError } from '../../platform/errors.ts';
import * as repo from './repo.ts';

export const SHOPPER_TOURS = ['skipa_home', 'store_first_visit'] as const;
export const STAFF_TOURS = ['dashboard', 'exit_first_shift'] as const;
/** The longest tour has a welcome and 4 steps (SH-F11); a little room for later steps. */
const MAX_STEP = 20;

export type TourSubject = { type: 'device' | 'user'; id: string };

export class ToursService {
  private readonly db: Database;
  private readonly now: () => Date;

  constructor(deps: { db: Database; now?: () => Date }) {
    this.db = deps.db;
    this.now = deps.now ?? (() => new Date());
  }

  async save(
    subject: TourSubject,
    tourKey: string,
    progress: { status: 'seen' | 'skipped' | 'completed'; stepReached: number },
  ) {
    const allowed: readonly string[] = subject.type === 'user' ? STAFF_TOURS : SHOPPER_TOURS;
    if (!allowed.includes(tourKey))
      throw new AppError('SYS-404', { message: `no tour ${tourKey} for this app` });
    if (progress.stepReached < 0 || progress.stepReached > MAX_STEP)
      throw new AppError('SYS-400', {
        message: `stepReached must be 0–${String(MAX_STEP)}`,
        details: { field: 'stepReached', reason: 'out_of_range' },
      });
    await this.db.withPlatformTx((tx) =>
      repo.saveProgress(tx, {
        subjectType: subject.type,
        subjectId: subject.id,
        tourKey,
        status: progress.status,
        stepReached: progress.stepReached,
        now: this.now(),
      }),
    );
  }
}
