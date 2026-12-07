import { describe, expect, it } from 'vitest';

import { MAX_QUESTION_LENGTH, questionKey, scrubQuestion } from './question-scrub.ts';

describe('help question scrubbing (HP-15)', () => {
  it('removes phone, card and account numbers but keeps short numbers', () => {
    expect(scrubQuestion('I was charged twice, call me on 0803 118 1180')).toBe(
      'I was charged twice, call me on [number]',
    );
    expect(scrubQuestion('card 5399 8312 3456 4081 debited ₦1,500 for 2 items')).toBe(
      'card [number] debited ₦1,500 for 2 items',
    );
    expect(scrubQuestion('my number is +2348031181180')).toBe('my number is [number]');
  });

  it('removes emails and links', () => {
    expect(scrubQuestion('email sola.a@gmail.com about https://x.co/r?id=1 please')).toBe(
      'email [email] about [link] please',
    );
  });

  it('keeps one line of at most 300 characters', () => {
    expect(scrubQuestion('  where\n\nis   the exit ')).toBe('where is the exit');
    const long = scrubQuestion('a '.repeat(400));
    expect(long.length).toBeLessThanOrEqual(MAX_QUESTION_LENGTH);
    expect(long.endsWith('…')).toBe(true);
  });

  it('counts the same question once whatever the case and punctuation', () => {
    expect(questionKey('Do you sell GAS?')).toBe(questionKey('do you sell gas'));
  });
});
