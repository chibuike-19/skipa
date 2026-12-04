// The platform report adds up the stores' own figures (13.4), as reports/service.ts does.
import { describe, expect, it } from 'vitest';

import { storeReport } from './analytics.ts';
import { platformReport } from './platform.ts';
import { BRANCHES } from './seed.ts';

const NOW = new Date('2026-12-04T12:00:00Z');
const RANGE = { from: '2026-11-05', to: '2026-12-04' };
const totals = (r: unknown) => (r as { totals: Record<string, number | null> }).totals;

describe('platformReport', () => {
  it('counts Adunni Mart’s sales as its own dashboard does', () => {
    const adunni = BRANCHES.filter((b) => b.code !== 'VI').map((b) => b.branch.branchId);
    const own = totals(storeReport('sales', { ...RANGE, branchId: null }, adunni, NOW));
    const compare = platformReport('store_comparison', RANGE, { now: NOW }) as {
      series: { key: string; points: { y: number }[] }[];
    };
    const sum = compare.series
      .find((s) => s.key === 'Adunni Mart')
      ?.points.reduce((n, p) => n + p.y, 0);
    expect(sum).toBe(own.sales_kobo);
    expect(compare.series.map((s) => s.key)).toEqual([
      'Adunni Mart',
      'Harbour Grocers',
      'Bode’s Supermarket',
    ]);
  });

  it('charges the fee on the paid store’s sales only (pilots pay none)', () => {
    const vi = BRANCHES.filter((b) => b.code === 'VI').map((b) => b.branch.branchId);
    const harbour = totals(storeReport('sales', { ...RANGE, branchId: null }, vi, NOW));
    const revenue = totals(platformReport('revenue', RANGE, { now: NOW }));
    expect(revenue.skipa_fee_kobo).toBeCloseTo((harbour.sales_kobo ?? 0) * 0.02, -3);
    expect(revenue.sales_kobo).toBeGreaterThan(harbour.sales_kobo ?? 0);
  });

  it('dates weekly loss counts on finished weeks’ Mondays, and refuses a long range', () => {
    const loss = platformReport('loss', RANGE, { now: NOW }) as {
      series: { key: string; points: { x: string; y: number }[] }[];
    };
    const counted = loss.series.find((s) => s.key === 'loss_kobo')?.points.filter((p) => p.y > 0);
    expect(counted?.map((p) => p.x)).toEqual(['2026-11-09', '2026-11-16', '2026-11-23']);
    expect(platformReport('growth', { from: '2026-01-01' }, { now: NOW })).toMatchObject({
      code: 'SYS-400',
      field: 'to',
    });
    expect(totals(platformReport('conversion', RANGE, { now: NOW, empty: true }))).toMatchObject({
      paid: 0,
      conversion_rate: null,
    });
  });
});
