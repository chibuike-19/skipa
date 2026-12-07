// The daily summary (AD §6.9, SD-06, design SD-Email "daily"): at 21:30 WAT each store manager gets
// their branches' day and head office every branch. It leads with the money through Skipa, then
// four figures (sales against the same weekday last week, shoppers and how many came back, exit
// checks with flags and mismatches, refunds with the ones waiting for this person), the top
// products, the two busiest hours and each branch with its open problem named. Bulk email (held by
// the budget guard when the day's quota is tight); people may switch it off (NT-04); nobody gets a
// summary of a day with nothing in it.
import { formatNaira, kobo } from '@skipa/domain/money';
import { addWatDays, formatWatDate, watDate, watDayRange, type WatDate } from '@skipa/domain/time';

import { maskEmail } from '../../platform/crypto.ts';
import type { Database, Tx } from '../../platform/db.ts';
import type { Logger } from '../../platform/logger.ts';
import type { Enqueuer } from '../../platform/queue.ts';
import type { IdentityService } from '../identity/service.ts';
import type { EmailSection } from './email-layout.ts';
import * as repo from './repo.ts';
import type { NotificationsService } from './service.ts';

type BranchDay = Awaited<ReturnType<typeof repo.branchDay>>[number];
type Figures = Awaited<ReturnType<typeof repo.summaryFigures>>;

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-NG')} ${n === 1 ? one : many}`;

const naira = (k: number) => formatNaira(kobo(k));

const weekdayFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  weekday: 'long',
});
const dayMonthFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  weekday: 'long',
  day: 'numeric',
  month: 'short',
});

/** "+11%", "−4%", or null when there is nothing to compare with. */
export function changeOn(now: number, before: number): string | null {
  if (before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct >= 0 ? '+' : '−'}${String(Math.abs(pct))}%`;
}

/** "13:00–14:00" for hour 13 (WAT). */
export function hourRange(hour: number): string {
  const h = (n: number) => `${String(n % 24).padStart(2, '0')}:00`;
  return `${h(hour)}–${h(hour + 1)}`;
}

/** One branch in the plain-text part: its day and, if any, the problem open on it. */
export function summaryLine(b: BranchDay, problems: readonly string[] = []): string {
  const parts = [
    `${b.name} (${b.code}): ${plural(b.sales, 'sale')}, ${naira(b.amountKobo)}`,
    `${plural(b.checks, 'exit check')}, ${plural(b.mismatches, 'mismatch', 'mismatches')}`,
  ];
  if (b.refunds > 0) parts.push(plural(b.refunds, 'refund request'));
  if (problems[0] !== undefined)
    parts.push(
      problems.length > 1 ? `${problems[0]} (+${String(problems.length - 1)} more)` : problems[0],
    );
  return parts.join(' · ');
}

/** The HTML's figure tiles and lists (SD-Email "daily"). */
export function summaryView(
  f: Figures,
  branches: readonly BranchDay[],
  problems: ReadonlyMap<string, readonly string[]>,
  weekday: string,
) {
  const change = changeOn(f.amountKobo, f.lastWeekAmountKobo);
  const returningPct = f.shoppers === 0 ? 0 : Math.round((f.returning / f.shoppers) * 100);
  const tiles = [
    {
      label: 'Sales',
      value: naira(f.amountKobo),
      detail: `${plural(f.receipts, 'receipt')}${change === null ? '' : ` · ${change} on last ${weekday}`}`,
    },
    {
      label: 'Shoppers',
      value: f.shoppers.toLocaleString('en-NG'),
      detail: `${String(returningPct)}% returning`,
    },
    {
      label: 'Exit checks',
      value: f.checks.toLocaleString('en-NG'),
      detail: `${String(f.flagged)} flagged · ${plural(f.mismatches, 'mismatch', 'mismatches')}`,
      bad: f.mismatches > 0,
    },
    {
      label: 'Refunds',
      value: f.refunds.toLocaleString('en-NG'),
      detail: f.waiting === 0 ? 'None waiting for you' : `${String(f.waiting)} waiting for you`,
      bad: f.waiting > 0,
    },
  ];
  const sections: EmailSection[] = [];
  if (f.topProducts.length > 0)
    sections.push({
      title: 'Top products',
      rows: f.topProducts.map((p) => ({ label: p.name, value: `${String(p.units)} sold` })),
    });
  if (f.peakHours.length > 0)
    sections.push({
      title: 'Peak hours',
      rows: f.peakHours.map((h) => ({ label: hourRange(h.hour), value: naira(h.amountKobo) })),
    });
  if (branches.length > 1 || branches.some((b) => (problems.get(b.branchId) ?? []).length > 0))
    sections.push({
      title: 'By branch',
      rows: branches.map((b) => {
        const open = problems.get(b.branchId) ?? [];
        const problem =
          open[0] === undefined
            ? ''
            : ` · ${open[0]}${open.length > 1 ? ` (+${String(open.length - 1)} more)` : ''}`;
        return { label: b.name, value: `${naira(b.amountKobo)}${problem}`, bad: open.length > 0 };
      }),
    });
  return { tiles, sections };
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

  private async figures(
    tx: Tx,
    organisationId: string,
    branchIds: readonly string[],
    date: WatDate,
    headOffice: boolean,
  ) {
    const lastWeek = addWatDays(date, -7);
    return repo.summaryFigures(tx, {
      organisationId,
      branchIds,
      day: watDayRange(date, date),
      lastWeek: watDayRange(lastWeek, lastWeek),
      // Managers decide refunds up to the limit; head office decides any (AD §6.3).
      waitingStatuses: headOffice ? ['requested', 'awaiting_head_office'] : ['requested'],
    });
  }

  /** One store's summaries for a WAT date. Returns how many emails were queued. */
  async send(organisationId: string, date: string) {
    const watDay = date as WatDate;
    const day = watDayRange(watDay, watDay);
    const base = this.deps.storeAppUrl.replace(/\/$/, '');
    const link = `${base}/live`;
    const noon = new Date(day.start.getTime() + 12 * 3_600_000);
    const weekday = weekdayFormat.format(noon);
    return this.deps.db.withPlatformTx(async (tx) => {
      const storeName = await repo.organisationName(tx, organisationId);
      const branches = await repo.branchDay(tx, organisationId, day);
      const problems = await repo.openBranchAlerts(tx, organisationId);
      let sent = 0;
      for (const person of await this.deps.identity.summaryRecipientsIn(tx, organisationId)) {
        const headOffice = person.role === 'head_office_admin';
        const mine = branches.filter((b) => headOffice || person.branchIds.includes(b.branchId));
        if (!mine.some((b) => b.sales + b.checks + b.refunds > 0)) continue;
        const f = await this.figures(
          tx,
          organisationId,
          mine.map((b) => b.branchId),
          watDay,
          headOffice,
        );
        const total = naira(f.amountKobo);
        const view = summaryView(f, mine, problems, weekday);
        const id = await this.deps.notifications.sendAlertEmail(tx, {
          to: person.email,
          destinationMasked: maskEmail(person.email),
          templateKey: 'daily_summary',
          priority: 'bulk',
          params: {
            name: person.name,
            storeName,
            total,
            date: formatWatDate(noon),
            when: `${dayMonthFormat.format(noon)}, 21:30`,
            headline: `${total} through Skipa today`,
            preview: view.tiles.map((t) => `${t.label} ${t.value}`).join(' · '),
            figures: view.tiles.map((t) => `${t.label}: ${t.value} (${t.detail})`).join('\n'),
            lines: mine.map((b) => summaryLine(b, problems.get(b.branchId))).join('\n'),
            link,
            settingsLink: `${base}/settings?tab=notifications`,
          },
          extras: view,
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
