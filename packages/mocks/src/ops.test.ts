// Errors as monitoring/service.ts lists them (ER-11), and platform FAQs the help chat uses (HP-02).
import { afterEach, describe, expect, it } from 'vitest';

import { errorSummaries } from './ops.ts';
import { PLATFORM_FAQS } from './seed.ts';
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
