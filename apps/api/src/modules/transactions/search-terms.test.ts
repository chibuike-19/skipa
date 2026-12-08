import { describe, expect, it } from 'vitest';

import { searchTerms } from './service.ts';

describe('receipt search terms (gap 40)', () => {
  it('reads 4 digits as the end of a phone number, and numbers as naira', () => {
    expect(searchTerms('0803')).toEqual({ phoneLast4: '0803', qAmountKobo: 80_300 });
    expect(searchTerms(' 11 80 ')).toEqual({ phoneLast4: '1180', qAmountKobo: 118_000 });
    expect(searchTerms('₦8,950')).toEqual({ phoneLast4: null, qAmountKobo: 895_000 });
    expect(searchTerms('NGN 8950.5')).toEqual({ phoneLast4: null, qAmountKobo: 895_050 });
    expect(searchTerms('8950.505')).toEqual({ phoneLast4: null, qAmountKobo: null });
    expect(searchTerms('SKP-LK-04815')).toEqual({ phoneLast4: null, qAmountKobo: null });
    expect(searchTerms('0')).toEqual({ phoneLast4: null, qAmountKobo: null });
    expect(searchTerms(undefined)).toEqual({ phoneLast4: null, qAmountKobo: null });
  });
});
