// The daily summary (AD §6.9): at 21:30 WAT each store manager gets their branches' day and head
// office every branch: sales, exit checks and mismatches, refund requests and open alerts. Bulk
// email (held by the budget guard when the day's quota is tight); people may switch it off (NT-04);
// nobody gets a summary of a day with nothing in it.
import { formatNaira, kobo } from '@skipa/domain/money';
import { formatWatDate, watDate, watDayRange } from '@skipa/domain/time';

import { maskEmail } from '../../platform/crypto.ts';
import type { Database } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import type { IdentityService } from '../identity/service.ts';
import * as repo from './repo.ts';
import type { NotificationsService } from './service.ts';

type BranchDay = Awaited<ReturnType<typeof repo.branchDay>>[number];

const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

export function summaryLine(b: BranchDay): string {
  return [
    `${b.name} (${b.code}): ${plural(b.sales, 'sale')}, ${formatNaira(kobo(b.amountKobo))}`,
    `${plural(b.checks, 'exit check')}, ${plural(b.mismatches, 'mismatch')}`.replace(
      'mismatchs',
      'mismatches',
    ),
    plural(b.refunds, 'refund request'),
    plural(b.openAlerts, 'open alert'),
  ].join(' · ');
}

export class DailySummary {
  private readonly deps: {
    db: Database;
    queue: Enqueuer;
    notifications: NotificationsService;
    identity: IdentityService;
    logger: Logger;
    storeAppUrl: string;
    now?: (() => Date) | undefined;
  };

  constructor(deps: DailySummary['deps']) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  /** notifications.daily_summary without an organisation: one job per store with a live branch. */
  async schedule() {
    const date = watDate(this.now());
    await this.deps.db.withPlatformTx(async (tx) => {
      for (const organisationId of await repo.summaryOrganisations(tx))
        await this.deps.queue.enqueue(
          tx,
          'notifications.daily_summary',
          { organisationId, date },
          { singletonKey: `${organisationId}:${date}`, singletonSeconds: 3_600 },
        );
    });
  }

  /** One store's summaries for a WAT date. Returns how many emails were queued. */
  async send(organisationId: string, date: string) {
    const day = watDayRange(date as never, date as never);
    const link = `${this.deps.storeAppUrl.replace(/\/$/, '')}/live`;
    return this.deps.db.withPlatformTx(async (tx) => {
      const branches = await repo.branchDay(tx, organisationId, day);
      let sent = 0;
      for (const person of await this.deps.identity.summaryRecipientsIn(tx, organisationId)) {
        const mine = branches.filter(
          (b) => person.role === 'head_office_admin' || person.branchIds.includes(b.branchId),
        );
        if (!mine.some((b) => b.sales + b.checks + b.refunds > 0)) continue;
        const id = await this.deps.notifications.sendAlertEmail(tx, {
          to: person.email,
          destinationMasked: maskEmail(person.email),
          templateKey: 'daily_summary',
          priority: 'bulk',
          params: {
            name: person.name,
            date: formatWatDate(new Date(day.start.getTime() + 12 * 3_600_000)),
            lines: mine.map(summaryLine).join('\n'),
            link,
          },
          recipient: { type: 'user', id: person.id },
          organisationId,
          related: { type: 'organisation', id: organisationId },
        });
        if (id !== null) sent += 1;
      }
      this.deps.logger.info(
        { event: 'notifications.daily_summary', organisation_id: organisationId, date, sent },
        'daily summary queued',
      );
      return sent;
    });
  }
}
