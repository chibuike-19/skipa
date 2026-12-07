import { describe, expect, it } from 'vitest';

import { lossEmail, pct, weekRange, type LossRow } from './loss-email.ts';

const row = (categoryName: string, loss: number | null, baseLoss: number | null): LossRow => ({
  branchName: 'Lekki Phase 1',
  categoryName,
  lossKobo: loss,
  skipaSalesKobo: loss === null ? null : 1_000_000,
  baseline:
    baseLoss === null ? null : { lossKobo: baseLoss, salesKobo: 1_000_000, agreedMarginBps: 100 },
});

const exits = { flagged: 186, mismatches: 9, skipped: 4, skippedBy: 1, signals: 1 };

describe('pilot loss email (SD-07)', () => {
  it('writes rates and week ranges as the design does', () => {
    expect(pct(62)).toBe('0.62%');
    expect(pct(100)).toBe('1.0%');
    expect(pct(120)).toBe('1.2%');
    expect(weekRange('2026-11-16')).toBe('16–22 Nov');
    expect(weekRange('2026-11-30')).toBe('30 Nov–6 Dec');
  });

  it('leads with the change against baseline and marks categories over their allowance', () => {
    const email = lossEmail(
      [
        row('Alcoholic drinks', 12_000, 9_000),
        row('Beauty', 8_000, 14_000),
        row('Snacks', null, 5_000),
      ],
      exits,
      '2026-11-16',
    );
    // 20,000 / 2,000,000 = 1.0% against 23,000 / 2,000,000 = 1.15%.
    expect(email.headline).toBe('Loss is down 13% against your baseline');
    expect(email.change).toBe('loss down 13% on baseline');
    expect(email.tiles.map((t) => [t.label, t.value, t.detail])).toEqual([
      ['Loss this week', '1.0%', 'Baseline 1.15%'],
      ['Agreed margin', '1.0%', 'You’re inside it'],
      ['Mismatches', '9', 'Of 186 flagged baskets'],
      ['Skipped flagged checks', '4', 'All by one checker'],
    ]);
    const categories = email.sections[0]?.rows ?? [];
    expect(categories[0]).toEqual({
      label: 'Alcoholic drinks',
      value: '1.2% (was 0.9%)',
      bad: false,
    });
    expect(categories[2]).toEqual({
      label: 'Snacks',
      value: 'Not counted yet: enter it in the report',
    });
    expect(email.text).not.toMatch(/OVER/);
  });

  it('suggests next steps for categories over their allowance', () => {
    const email = lossEmail([row('Alcoholic drinks', 25_000, 9_000)], exits, '2026-11-16');
    expect(email.sections[0]?.rows[0]).toMatchObject({ bad: true });
    expect(email.sections[0]?.rows[0]?.value).toContain('over its allowance');
    expect(email.sections[1]?.title).toBe('Worth a look');
    expect(email.sections[1]?.rows.map((r) => r.label)).toEqual([
      'Alcoholic drinks above its allowance',
      '1 exit check pattern stood out',
    ]);
  });
});
