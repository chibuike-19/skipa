import { describe, expect, it } from 'vitest';

import {
  insightsFor,
  definitionsFor,
  isMonday,
  lossRateBps,
  lossStatus,
  ReportRangeError,
  reportRange,
  weekStartOf,
} from './reports.ts';
import { parseWatDate } from './time.ts';

const today = parseWatDate('2026-12-02');

describe('reportRange', () => {
  it('defaults to the last 7 days by day', () => {
    expect(reportRange({}, today)).toEqual({
      from: '2026-11-26',
      to: '2026-12-02',
      granularity: 'day',
    });
  });

  it('limits the range per granularity and rejects bad input', () => {
    expect(() => reportRange({ from: '2026-11-20', granularity: 'hour' }, today)).toThrow(
      ReportRangeError,
    );
    expect(reportRange({ from: '2026-11-26', granularity: 'hour' }, today).granularity).toBe(
      'hour',
    );
    expect(() => reportRange({ granularity: 'month' }, today)).toThrow('hour, day or week');
    expect(() => reportRange({ from: '2026-12-05' }, today)).toThrow('from is after to');
    expect(() => reportRange({ to: '2026-13-01' }, today)).toThrow('to must be a date');
  });
});

describe('weeks', () => {
  it('start on Monday', () => {
    expect(weekStartOf(parseWatDate('2026-12-02'))).toBe('2026-11-30');
    expect(weekStartOf(parseWatDate('2026-12-06'))).toBe('2026-11-30');
    expect(isMonday(parseWatDate('2026-11-30'))).toBe(true);
    expect(isMonday(parseWatDate('2026-12-01'))).toBe(false);
  });
});

describe('loss (SD-07, PRD 2.4)', () => {
  it('compares the week with the baseline plus the agreed margin', () => {
    expect(lossRateBps(2_500, 100_000)).toBe(250);
    expect(lossRateBps(1, 0)).toBeNull();
    const baseline = { lossKobo: 2_000, salesKobo: 100_000, agreedMarginBps: 300 }; // 2% + 3%
    expect(lossStatus({ count: { lossKobo: 5_000, skipaSalesKobo: 100_000 }, baseline })).toEqual({
      status: 'within',
      rateBps: 500,
      allowedBps: 500,
    });
    expect(
      lossStatus({ count: { lossKobo: 5_100, skipaSalesKobo: 100_000 }, baseline }).status,
    ).toBe('over');
    expect(lossStatus({ count: null, baseline }).status).toBe('no_count');
    expect(lossStatus({ count: { lossKobo: 1, skipaSalesKobo: 0 }, baseline }).status).toBe(
      'no_sales',
    );
    expect(lossStatus({ count: { lossKobo: 1, skipaSalesKobo: 10 }, baseline: null }).status).toBe(
      'no_baseline',
    );
  });

  it('returns only known definitions', () => {
    expect(Object.keys(definitionsFor(['sessions', 'nope']))).toEqual(['sessions']);
  });
});

describe('insights (gap 60)', () => {
  it('notes figures that moved 10% or more, largest first, with good or bad news', () => {
    expect(
      insightsFor(
        'sales',
        { sales_kobo: 118_000, avg_basket_kobo: 1_050 },
        { sales_kobo: 100_000, avg_basket_kobo: 1_000 },
        7,
      ),
    ).toEqual([
      {
        metric: 'sales_kobo',
        change: 0.18,
        tone: 'good',
        text: 'Sales up 18% on the previous 7 days.',
      },
    ]);
    expect(insightsFor('support', { tickets: 6 }, { tickets: 10 }, 1)).toEqual([
      {
        metric: 'tickets',
        change: -0.4,
        tone: 'good',
        text: 'Support tickets down 40% on the day before.',
      },
    ]);
  });

  it('shows rates as both values, and skips small or missing bases', () => {
    expect(insightsFor('exit_loss', { mismatch_rate: 0.05 }, { mismatch_rate: 0.04 }, 30)).toEqual([
      {
        metric: 'mismatch_rate',
        change: 0.25,
        tone: 'bad',
        text: 'Exit mismatch rate rose to 5%, from 4% the previous 30 days.',
      },
    ]);
    expect(
      insightsFor('traffic', { sessions: 9, visitors: 8 }, { sessions: 4, visitors: 0 }, 7),
    ).toEqual([]);
    expect(insightsFor('funnel', { conversion_rate: null }, { conversion_rate: 0.3 }, 7)).toEqual(
      [],
    );
    expect(insightsFor('store_comparison', {}, {}, 7)).toEqual([]);
  });
});
