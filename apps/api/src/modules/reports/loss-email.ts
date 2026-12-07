// The pilot loss email (SD-07, design SD-Email "weekly", D-21): the store's loss last week against
// its baseline, the agreed margin, mismatches out of flagged baskets and flagged checks left
// unfinished, then each category against its own baseline ("1.2% (was 0.9%)", marked when over its
// allowance) and what is worth a look. Pure: the service reads the rows, this shapes the email.
import { formatNaira, kobo } from '@skipa/domain/money';
import { lossRateBps, lossStatus } from '@skipa/domain/reports';

import type { EmailSection } from '../notifications/email-layout.ts';

export interface LossRow {
  branchName: string;
  categoryName: string;
  lossKobo: number | null;
  skipaSalesKobo: number | null;
  baseline: { lossKobo: number; salesKobo: number; agreedMarginBps: number } | null;
}

export interface WeekExits {
  flagged: number;
  mismatches: number;
  skipped: number;
  skippedBy: number;
  signals: number;
}

/** "0.62%" from basis points (one or two decimals, as the design writes them). */
export function pct(bps: number): string {
  const whole = Math.trunc(Math.abs(bps) / 100);
  const cents = String(Math.abs(bps) % 100)
    .padStart(2, '0')
    .replace(/0$/, '');
  return `${bps < 0 ? '−' : ''}${String(whole)}.${cents === '' ? '0' : cents}%`;
}

const monthDay = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});

/** "16–22 Nov" or "28 Nov–4 Dec" for a week starting on a WAT date (YYYY-MM-DD). */
export function weekRange(weekStart: string): string {
  const start = new Date(`${weekStart}T12:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  const [sd = '', sm = ''] = monthDay.format(start).split(' ');
  const e = monthDay.format(end);
  return sm === e.split(' ')[1] ? `${sd}–${e}` : `${sd} ${sm}–${e}`;
}

export function lossEmail(rows: readonly LossRow[], exits: WeekExits, weekStart: string) {
  const counted = rows.filter((r) => r.lossKobo !== null && r.skipaSalesKobo !== null);
  const loss = counted.reduce((s, r) => s + (r.lossKobo ?? 0), 0);
  const sales = counted.reduce((s, r) => s + (r.skipaSalesKobo ?? 0), 0);
  const rate = lossRateBps(loss, sales);
  const withBaseline = counted.filter((r) => r.baseline !== null);
  const baseLoss = withBaseline.reduce((s, r) => s + (r.baseline?.lossKobo ?? 0), 0);
  const baseSales = withBaseline.reduce((s, r) => s + (r.baseline?.salesKobo ?? 0), 0);
  const baseRate = lossRateBps(baseLoss, baseSales);
  const margins = new Set(withBaseline.map((r) => r.baseline?.agreedMarginBps ?? 0));
  const margin = margins.size === 1 ? [...margins][0] : undefined;

  const lines = rows.map((r) => {
    const s = lossStatus({
      count:
        r.lossKobo !== null && r.skipaSalesKobo !== null
          ? { lossKobo: r.lossKobo, skipaSalesKobo: r.skipaSalesKobo }
          : null,
      baseline: r.baseline,
    });
    const was = r.baseline === null ? null : lossRateBps(r.baseline.lossKobo, r.baseline.salesKobo);
    return { r, s, was };
  });
  const over = lines.filter((l) => l.s.status === 'over');
  const branches = new Set(rows.map((r) => r.branchName));
  const name = (r: LossRow) =>
    branches.size > 1 ? `${r.branchName} · ${r.categoryName}` : r.categoryName;

  // Headline and subject: the change against baseline when both exist, else what is over.
  let change: string;
  let headline: string;
  if (rate !== null && baseRate !== null && baseRate > 0) {
    const diff = Math.round(((rate - baseRate) / baseRate) * 100);
    change =
      diff === 0
        ? 'loss level with baseline'
        : `loss ${diff < 0 ? 'down' : 'up'} ${String(Math.abs(diff))}% on baseline`;
    headline =
      diff === 0
        ? 'Loss is level with your baseline'
        : `Loss is ${diff < 0 ? 'down' : 'up'} ${String(Math.abs(diff))}% against your baseline`;
  } else {
    change =
      over.length === 0
        ? 'no category over its allowance'
        : `${String(over.length)} ${over.length === 1 ? 'category' : 'categories'} over its allowance`;
    headline = change.charAt(0).toUpperCase() + change.slice(1);
  }

  const inside =
    rate !== null && baseRate !== null && margin !== undefined ? rate <= baseRate + margin : null;
  const tiles = [
    {
      label: 'Loss this week',
      value: rate === null ? 'Not counted' : pct(rate),
      detail: baseRate === null ? 'No baseline yet' : `Baseline ${pct(baseRate)}`,
      bad: inside === false,
    },
    margin !== undefined
      ? {
          label: 'Agreed margin',
          value: pct(margin),
          detail:
            inside === null
              ? 'Count every category to compare'
              : inside
                ? 'You’re inside it'
                : 'You’re over it',
          bad: inside === false,
        }
      : {
          label: 'Within allowance',
          value: `${String(lines.filter((l) => l.s.status === 'within').length)} of ${String(lines.length)}`,
          detail: 'categories (baseline + agreed margin)',
          bad: over.length > 0,
        },
    {
      label: 'Mismatches',
      value: String(exits.mismatches),
      detail: `Of ${String(exits.flagged)} flagged ${exits.flagged === 1 ? 'basket' : 'baskets'}`,
      bad: exits.mismatches > 0,
    },
    {
      label: 'Skipped flagged checks',
      value: String(exits.skipped),
      detail:
        exits.skipped === 0
          ? 'Every flagged check was finished'
          : exits.skippedBy === 1
            ? 'All by one checker'
            : `By ${String(exits.skippedBy)} checkers`,
      bad: exits.skipped > 0,
    },
  ];

  const categoryRows = lines.map(({ r, s, was }) => {
    const wasText = was === null ? 'no baseline' : `was ${pct(was)}`;
    if (s.status === 'no_count' || s.status === 'no_sales')
      return { label: name(r), value: 'Not counted yet: enter it in the report' };
    const value = `${pct(s.rateBps ?? 0)} (${wasText})${s.status === 'over' ? ' · over its allowance' : ''}`;
    return { label: name(r), value, bad: s.status === 'over' };
  });
  const worth = [
    ...over.map(({ r }) => ({
      label: `${name(r)} above its allowance`,
      value: 'Try a higher random check rate',
    })),
    ...(exits.signals > 0
      ? [
          {
            label: `${String(exits.signals)} exit check ${exits.signals === 1 ? 'pattern' : 'patterns'} stood out`,
            value: 'Review in Exit checks',
          },
        ]
      : []),
  ];
  const sections: EmailSection[] = [
    { title: 'Loss per category vs baseline', rows: categoryRows },
    ...(worth.length > 0 ? [{ title: 'Worth a look', rows: worth }] : []),
  ];

  const text = [
    ...tiles.map((t) => `${t.label}: ${t.value} (${t.detail})`),
    '',
    ...categoryRows.map((c) => `${c.label}: ${c.value}`),
    ...(worth.length > 0
      ? ['', 'Worth a look:', ...worth.map((w) => `${w.label}: ${w.value}`)]
      : []),
  ].join('\n');

  return {
    weekRange: weekRange(weekStart),
    change,
    headline,
    preview: `Loss ${rate === null ? 'not counted' : pct(rate)} · ${String(exits.mismatches)} mismatches of ${String(exits.flagged)} flagged`,
    lossText: loss === 0 ? '' : formatNaira(kobo(loss)),
    tiles,
    sections,
    text,
  };
}
