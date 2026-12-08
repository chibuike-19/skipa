// Live activity (SD-Live right column, canvas Feed): today's check-ins, payments, exit checks,
// refund requests and tickets, newest first, written from the API's typed items. Shoppers appear
// by the store label only. A line from the last minute is highlighted; on All branches each line
// names its branch. Read out politely as new lines arrive.
import { cx, Icon, type Glyph } from '@skipa/ui';

import { en } from '../../i18n/en.ts';
import { naira, watTime } from '../../lib/format.ts';
import type { ActivityItem } from './live.ts';

const f = en.live.feed;

type Tone = 'success' | 'pending' | 'mismatch' | 'neutral' | 'warning' | 'error';

const TONE: Record<Tone, string> = {
  success: 'bg-status-success-bg text-status-success-text',
  pending: 'bg-status-pending-bg text-status-pending-text',
  mismatch: 'bg-exit-mismatch-bg text-exit-mismatch-text',
  neutral: 'bg-sunken text-secondary',
  warning: 'bg-status-warning-bg text-status-warning-text',
  error: 'bg-status-error-bg text-status-error-text',
};

const amount = (kobo: number | null) => (kobo === null ? '' : naira(kobo));

/** One line of the feed: its words, icon and tone. */
export function feedLine(a: ActivityItem): { text: string; glyph: Glyph; tone: Tone } {
  const ref = a.reference ?? '';
  switch (a.kind) {
    case 'check_in':
      return { text: f.checkIn(a.shopperLabel), glyph: 'scan', tone: 'neutral' };
    case 'paid':
      return {
        text: f.paid(
          a.shopperLabel,
          amount(a.amountKobo),
          f.channel[a.detail ?? ''] ?? 'card',
          ref,
        ),
        glyph: 'check',
        tone: 'success',
      };
    case 'exit_check':
      switch (a.detail) {
        case 'mismatch':
          return { text: f.exitMismatch(ref), glyph: 'alert', tone: 'mismatch' };
        case 'invalid':
          return { text: f.exitInvalid(ref), glyph: 'close', tone: 'error' };
        case 'abandoned':
          return { text: f.exitAbandoned(ref), glyph: 'clock', tone: 'pending' };
        case 'match':
          return { text: f.exitMatch(a.shopperLabel), glyph: 'exit', tone: 'success' };
        default:
          return { text: f.exitClear(a.shopperLabel), glyph: 'exit', tone: 'success' };
      }
    case 'refund_requested':
      return {
        text: f.refund(
          amount(a.amountKobo),
          (en.refunds.reasons[a.detail ?? ''] ?? en.refunds.reasons.other ?? '').toLowerCase(),
        ),
        glyph: 'refund',
        tone: 'warning',
      };
    case 'ticket':
      return {
        text: f.ticket(
          a.shopperLabel,
          (
            en.support.categories[a.detail ?? ''] ??
            en.support.categories.other ??
            ''
          ).toLowerCase(),
        ),
        glyph: 'chat',
        tone: 'neutral',
      };
  }
}

const FRESH_MS = 60_000;
/** Lines shown: the newest; the rest are in their own pages (receipts, exit checks, refunds). */
const SHOWN = 10;

export function ActivityFeed({
  items,
  allBranches,
  now,
}: {
  items: ActivityItem[];
  allBranches: boolean;
  now: Date;
}) {
  return (
    <section
      aria-labelledby="feed-title"
      className="flex w-[380px] flex-none flex-col self-start rounded-lg border border-subtle bg-surface px-5 py-4"
    >
      <h2 id="feed-title" className="t-d-h3 m-0 mb-3">
        {en.live.feedTitle}
      </h2>
      {items.length === 0 ? (
        <p className="t-d-body m-0 border-t border-subtle pt-3 text-secondary">
          {en.live.feedEmpty}
        </p>
      ) : (
        <ol aria-live="polite" className="m-0 flex list-none flex-col p-0">
          {items.slice(0, SHOWN).map((a) => {
            const line = feedLine(a);
            const fresh = now.getTime() - Date.parse(a.at) < FRESH_MS;
            return (
              <li
                key={a.id}
                className={cx(
                  'grid grid-cols-[48px_28px_minmax(0,1fr)] items-center gap-2 border-t border-subtle py-[10px]',
                  fresh && 'bg-status-info-bg',
                )}
              >
                <span className="t-d-caption text-muted tabular-nums">{watTime(a.at)}</span>
                <span
                  aria-hidden
                  className={cx(
                    'flex size-[28px] items-center justify-center rounded-full',
                    TONE[line.tone],
                  )}
                >
                  <Icon glyph={line.glyph} size={16} />
                </span>
                <span className="t-d-body">
                  {allBranches ? f.at(line.text, a.branchName) : line.text}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
