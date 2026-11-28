import { describe, expect, it } from 'vitest';

import { nextBudgetRelease, startOfWatMonth } from './jobs.ts';
import { BUILT_IN_TEMPLATES, placeholders, render, TemplateError } from './templates.ts';

describe('render', () => {
  it('fills placeholders', () => {
    expect(render('Code {{code}}, {{ name }}.', { code: '123456', name: 'Ada' })).toBe(
      'Code 123456, Ada.',
    );
  });

  it('refuses to send a message with a missing value', () => {
    expect(() => render('Code {{code}}', {})).toThrow(TemplateError);
  });
});

describe('built-in templates', () => {
  it('has one version 1 per key and channel', () => {
    const keys = BUILT_IN_TEMPLATES.map((t) => `${t.key}/${t.channel}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(BUILT_IN_TEMPLATES.every((t) => t.version === 1)).toBe(true);
  });

  it('uses SMS only for the shopper code (brief §2)', () => {
    expect(BUILT_IN_TEMPLATES.filter((t) => t.channel === 'sms').map((t) => t.key)).toEqual([
      'shopper_code',
    ]);
  });

  it('keeps the shopper code SMS to one segment', () => {
    const sms = BUILT_IN_TEMPLATES.find((t) => t.key === 'shopper_code');
    expect(render(sms?.body ?? '', { code: '123456' }).length).toBeLessThanOrEqual(160);
  });

  it('puts the code only in the body of code emails', () => {
    for (const t of BUILT_IN_TEMPLATES.filter((x) => x.key.endsWith('_code'))) {
      expect(placeholders(t.body)).toContain('code');
      expect(placeholders(t.subject ?? '')).toEqual([]);
    }
  });
});

describe('email budget windows (WAT)', () => {
  it('releases held mail at the next 06:00 WAT', () => {
    // 04:00 WAT = 03:00 UTC: release the same morning.
    expect(nextBudgetRelease(new Date('2026-11-28T03:00:00Z')).toISOString()).toBe(
      '2026-11-28T05:00:00.000Z',
    );
    // 21:30 WAT: release tomorrow morning.
    expect(nextBudgetRelease(new Date('2026-11-28T20:30:00Z')).toISOString()).toBe(
      '2026-11-29T05:00:00.000Z',
    );
    // 23:30 UTC on the 30th is already 1 December in Lagos.
    expect(nextBudgetRelease(new Date('2026-11-30T23:30:00Z')).toISOString()).toBe(
      '2026-12-01T05:00:00.000Z',
    );
  });

  it('starts the month at midnight WAT', () => {
    expect(startOfWatMonth(new Date('2026-11-30T23:30:00Z')).toISOString()).toBe(
      '2026-11-30T23:00:00.000Z',
    );
    expect(startOfWatMonth(new Date('2026-11-15T12:00:00Z')).toISOString()).toBe(
      '2026-10-31T23:00:00.000Z',
    );
  });
});
