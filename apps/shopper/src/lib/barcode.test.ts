import { describe, expect, it } from 'vitest';

import { barcodeKey, expandUpcE, isValidBarcode, looksLikeBarcode, lookupKeys } from './barcode.ts';

describe('barcodes (SH-09)', () => {
  it('validates GS1 check digits for EAN-13, EAN-8 and UPC-A', () => {
    expect(isValidBarcode('4006381333931')).toBe(true);
    expect(isValidBarcode('96385074')).toBe(true);
    expect(isValidBarcode('036000291452')).toBe(true);
    expect(isValidBarcode('4006381333932')).toBe(false);
    expect(isValidBarcode('12345')).toBe(false);
  });

  it('expands UPC-E to UPC-A for every last-digit rule', () => {
    expect(expandUpcE('04252614')).toBe('042100005264');
    expect(expandUpcE('01234505')).toBe('012000003455');
    expect(expandUpcE('01234531')).toBe('012300000451');
    expect(expandUpcE('01234543')).toBe('012340000053');
    expect(expandUpcE('01234565')).toBe('012345000065');
    // Wrong check digit.
    expect(expandUpcE('01234566')).toBe(null);
    expect(expandUpcE('12345678')).toBe(null);
    expect(expandUpcE('2345678')).toBe(null);
  });

  it('looks UPC-A up as EAN-13 with a leading zero', () => {
    expect(barcodeKey('042100005264')).toBe('0042100005264');
    expect(barcodeKey('6156000231187')).toBe('6156000231187');
    expect(barcodeKey(' 6156 0002 3118 7 ')).toBe('6156000231187');
  });

  it('tries UPC-E first when the camera read UPC-E, EAN-8 only for EAN-8, both when typed', () => {
    expect(lookupKeys('04252614', 'upc_e')).toEqual(['0042100005264', '04252614']);
    expect(lookupKeys('04252614', 'ean_8')).toEqual(['04252614']);
    expect(lookupKeys('04252614')).toEqual(['04252614', '0042100005264']);
    expect(lookupKeys('')).toEqual([]);
  });

  it('accepts typed numbers of barcode length only', () => {
    expect(looksLikeBarcode('6151100054321')).toBe(true);
    expect(looksLikeBarcode('6151 1000 54321')).toBe(true);
    expect(looksLikeBarcode('615110005432')).toBe(true);
    expect(looksLikeBarcode('61511')).toBe(false);
    expect(looksLikeBarcode('615110005432a')).toBe(false);
  });
});
