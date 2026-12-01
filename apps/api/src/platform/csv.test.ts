import { describe, expect, it } from 'vitest';

import { parseCsv, writeCsv } from './csv.ts';

describe('writeCsv', () => {
  it('quotes where needed, keeps negatives and defuses formulas', () => {
    const text = writeCsv([
      ['name', 'amount'],
      ['Rice, long grain "5 kg"', '-500.00'],
      ['=HYPERLINK("x")', 3],
    ]);
    expect(text).toBe(
      'name,amount\r\n"Rice, long grain ""5 kg""",-500.00\r\n"\'=HYPERLINK(""x"")",3\r\n',
    );
    expect(parseCsv(text)[1]).toEqual(['Rice, long grain "5 kg"', '-500.00']);
  });
});
