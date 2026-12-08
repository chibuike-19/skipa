// Errors as monitoring/service.ts lists them (ER-11), and platform FAQs the help chat uses (HP-02).
import { afterEach, describe, expect, it } from 'vitest';

import { errorsOverview, errorSummaries, latestEvent, resolveError } from './ops.ts';
import { ORG, PLATFORM_FAQS } from './seed.ts';
import { resetState, storeFaqs } from './state.ts';

const NOW = new Date('2026-12-05T12:00:00Z');
const none = { from: null, module: null, organisationId: null, release: null };

afterEach(() => {
  resetState();
});

describe('errorSummaries', () => {
  it('groups by code and store over the last 7 days, newest first', () => {
    const rows = errorSummaries(none, { now: NOW });
    if ('field' in rows) throw new Error(rows.message);
    expect(rows[0]).toMatchObject({ code: 'PAY-007', storeName: 'Harbour Grocers', count: 216 });
    expect(rows.map((r) => r.code)).not.toContain('SYS-500');
    expect(rows.every((r, i) => i === 0 || (rows[i - 1]?.lastSeenAt ?? '') >= r.lastSeenAt)).toBe(
      true,
    );
  });

  it('filters by area, store, release and a WAT date, and refuses bad filters', () => {
    const pay = errorSummaries({ ...none, module: 'pay', from: '2026-12-05' }, { now: NOW });
    expect(pay).toEqual([expect.objectContaining({ code: 'PAY-007', count: 212 })]);
    const shopper = errorSummaries({ ...none, release: 'exit@1.4.1' }, { now: NOW });
    expect(shopper).toEqual([expect.objectContaining({ code: 'EXIT-004' })]);
    expect(errorSummaries({ ...none, module: 'payments' }, { now: NOW })).toMatchObject({
      field: 'module',
    });
    expect(errorSummaries({ ...none, organisationId: 'adunni' }, { now: NOW })).toMatchObject({
      field: 'organisationId',
    });
    expect(errorSummaries({ ...none, from: '2025-01-01' }, { now: NOW })).toMatchObject({
      field: 'from',
    });
  });
});

describe('platform FAQs', () => {
  it('a hidden platform answer stops being suggested', () => {
    const shown = () => storeFaqs.suggested(PLATFORM_FAQS, null, null).map((f) => f.question);
    expect(shown()).toContain('What are stars?');
    const stars = storeFaqs.list(PLATFORM_FAQS).find((f) => f.question === 'What are stars?');
    if (stars === undefined) throw new Error('no stars FAQ');
    storeFaqs.save(PLATFORM_FAQS, stars.id, { ...stars, active: false });
    expect(shown()).not.toContain('What are stars?');
  });
});

describe('errors figures, the newest event and resolving (gaps 96–97)', () => {
  it('gives sessions and the rate per release, and errors by browser', () => {
    const o = errorsOverview(null, { now: NOW });
    if ('field' in o) throw new Error(o.message);
    expect(o.sessions).toBe(7_420);
    expect(o.errorRatePct).toBe(0.9);
    expect(o.errorRateAlertPct).toBe(2);
    expect(o.uptime30dPct).toBeNull();
    expect(o.releases[0]).toMatchObject({ release: 'shopper@1.4.2', errorRatePct: 1.2 });
    expect(o.byBrowser[0]).toEqual({ browser: 'Chrome 119', events: 308 });
    expect(errorsOverview('soon', { now: NOW })).toMatchObject({ field: 'from' });
  });

  it('filters by browser and marks a code back after the release it was resolved in', () => {
    const rows = errorSummaries({ ...none, browser: 'chrome 119' }, { now: NOW });
    if ('field' in rows) throw new Error(rows.message);
    expect(rows.map((r) => r.code)).toEqual(['PAY-007', 'SCAN-002']);
    const scan = rows.find((r) => r.code === 'SCAN-002');
    expect(scan?.resolution).toMatchObject({ release: 'shopper@1.4.1', reopened: true });
  });

  it('gives the newest event with its logs, and resolves a known code only', () => {
    const e = latestEvent('PAY-007', null, NOW);
    expect(e).toMatchObject({
      storeName: 'Harbour Grocers',
      branchName: 'Victoria Island',
      role: 'shopper',
      resolution: null,
    });
    expect(e?.paystackLogsUrl).toMatch(/^https:\/\//);
    expect(latestEvent('NOTIF-002', null, NOW)?.paystackLogsUrl).toBeNull();
    expect(latestEvent('PAY-007', ORG.adunni, NOW)).toBeNull();

    expect(resolveError('NOPE-1', { release: 'x' }, 'Tolu')).toBe('unknown');
    expect(resolveError('PAY-007', { release: ' ' }, 'Tolu')).toMatchObject({ field: 'release' });
    resolveError('PAY-007', { release: 'shopper@1.4.3', note: 'Fixed' }, 'Tolu Adebayo');
    expect(latestEvent('PAY-007', null, NOW)?.resolution).toMatchObject({
      release: 'shopper@1.4.3',
      note: 'Fixed',
      resolvedByName: 'Tolu Adebayo',
    });
  });
});
