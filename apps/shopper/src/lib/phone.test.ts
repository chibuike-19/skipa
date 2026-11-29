import { describe, expect, it } from 'vitest';

import { displayPhone, toE164 } from './phone.ts';

describe('toE164', () => {
  it('accepts how Nigerians write mobile numbers', () => {
    for (const typed of ['0803 123 4567', '803-123-4567', '+234 803 123 4567', '2348031234567'])
      expect(toE164(typed)).toBe('+2348031234567');
    expect(toE164('0905 000 1111')).toBe('+2349050001111');
  });

  it('refuses short, foreign and landline numbers', () => {
    expect(toE164('803 123 45')).toBeNull();
    expect(toE164('+44 7700 900123')).toBeNull();
    expect(toE164('01 234 5678')).toBeNull();
  });

  it('formats for display', () => {
    expect(displayPhone('+2348031234567')).toBe('+234 803 123 4567');
  });
});
