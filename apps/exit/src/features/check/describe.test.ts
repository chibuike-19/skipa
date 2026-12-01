import { describe, expect, it } from 'vitest';

// The pack's fixture (packages/mocks/fixtures), valid against the contract.
import flaggedFixture from '../../../../../packages/mocks/fixtures/exit-flagged.json' with { type: 'json' };

import { barPosition, deltaPercent, gramsFrom, kg, tolerance, watTime } from '../../lib/format.ts';
import { describeCheck } from './describe.ts';
import { allTicked, checkStore, type Decision } from './store.ts';

const flagged = flaggedFixture.data as Decision;

describe('formatting', () => {
  it('weights, tolerance and times as the checker reads them', () => {
    expect(kg(9420)).toBe('9.42 kg');
    expect(tolerance(9420, { min: 9140, max: 9700 })).toBe('3%');
    expect(deltaPercent(96)).toBe('+1.0%');
    expect(deltaPercent(-850)).toBe('−8.5%');
    expect(gramsFrom('9.51')).toBe(9510);
    expect(gramsFrom('9.')).toBe(9000);
    expect(gramsFrom('0')).toBeNull();
    expect(gramsFrom('abc')).toBeNull();
    expect(barPosition(9140, { min: 9140, max: 9700 })).toBeCloseTo(0.35);
    expect(barPosition(9700, { min: 9140, max: 9700 })).toBeCloseTo(0.65);
    // WAT is UTC+1.
    expect(watTime('2026-11-25T13:39:00Z')).toBe('14:39');
  });
});

describe('describeCheck', () => {
  it('a large basket is weighed first, then its flagged items are checked', () => {
    const check = checkStore.add({ ...flagged, checkId: crypto.randomUUID() });
    expect(describeCheck(check)).toMatchObject({
      kind: 'large',
      title: 'Weigh the basket',
      detail: '19 items. Expected 9.42 kg (±3%).',
      facts: ['19 items', 'Paid 15:02'],
      reference: 'LK-04812',
      action: { next: 'weigh' },
    });
    checkStore.weighed(check.decision.checkId, 9510, {
      withinTolerance: true,
      deltaBps: 96,
      requiresFullCheck: false,
    });
    expect(describeCheck(check)).toMatchObject({ kind: 'flagged', title: 'Check 1 item' });
  });

  it('a weight outside tolerance makes every line required (EX-04)', () => {
    const check = checkStore.add({ ...flagged, checkId: crypto.randomUUID() });
    expect(check.required.size).toBe(1);
    checkStore.weighed(check.decision.checkId, 8620, {
      withinTolerance: false,
      deltaBps: -850,
      requiresFullCheck: true,
    });
    expect(check.fullCheck).toBe('weight');
    expect(check.required.size).toBe(2);
    for (const i of flagged.items ?? [])
      checkStore.tick(check.decision.checkId, i.orderItemId, true);
    expect(allTicked(check)).toBe(true);
  });

  it('invalid reasons each have a word; unknown ones read as not found', () => {
    const at = (invalidReason: string) =>
      describeCheck(
        checkStore.add({
          ...flagged,
          checkId: crypto.randomUUID(),
          decision: 'invalid',
          invalidReason: invalidReason as Decision['invalidReason'],
          items: [],
        }),
      );
    expect(at('refunded').title).toBe('Refunded');
    expect(at('not_paid').listSummary).toBe('No paid items to show');
    expect(at('something_new').title).toBe('Not found');
  });
});
