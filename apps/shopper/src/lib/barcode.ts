// Barcode rules for scanning (brief §11.3, SH-09): EAN-13, EAN-8, UPC-A and UPC-E. A UPC-E label is
// expanded to its UPC-A number, and UPC-A is the same product as EAN-13 with a leading 0, so the
// phone looks products up by one key. The catalogue is the authority: a code it lists is accepted
// as it is, because a store's POS may hold in-house codes that are not GS1 (domain/catalogue.ts).
import { isValidBarcode } from '@skipa/domain/catalogue';

export type BarcodeFormat = 'ean_13' | 'ean_8' | 'upc_a' | 'upc_e';
export const BARCODE_FORMATS: readonly BarcodeFormat[] = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

/** A detector's format name, if it is one of ours. */
export const asBarcodeFormat = (format: string): BarcodeFormat | undefined =>
  (BARCODE_FORMATS as readonly string[]).includes(format) ? (format as BarcodeFormat) : undefined;

/** Lookup key: digits only, UPC-A written as EAN-13. */
export function barcodeKey(barcode: string): string {
  const digits = barcode.replace(/\D/g, '');
  return digits.length === 12 ? `0${digits}` : digits;
}

/** UPC-E (8 digits: number system, 6 digits, check) → UPC-A (12 digits), or null. */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const ns = code.charAt(0);
  const d = code.slice(1, 7);
  const check = code.charAt(7);
  const last = Number(d.charAt(5));
  let body: string;
  if (last <= 2) body = `${d.slice(0, 2)}${String(last)}0000${d.slice(2, 5)}`;
  else if (last === 3) body = `${d.slice(0, 3)}00000${d.slice(3, 5)}`;
  else if (last === 4) body = `${d.slice(0, 4)}00000${d.charAt(4)}`;
  else body = `${d.slice(0, 5)}0000${String(last)}`;
  const upcA = `${ns}${body}${check}`;
  return isValidBarcode(upcA) ? upcA : null;
}

/**
 * The keys to try for a read, best first. The camera says which format it read; a typed number
 * doesn't, so 8 digits are tried as EAN-8 and then as UPC-E.
 */
export function lookupKeys(raw: string, format?: BarcodeFormat): string[] {
  const digits = raw.replace(/\D/g, '');
  if (digits === '') return [];
  const keys = [barcodeKey(digits)];
  if (digits.length === 8 && format !== 'ean_8') {
    const upcA = expandUpcE(digits);
    if (upcA !== null) {
      if (format === 'upc_e') keys.unshift(barcodeKey(upcA));
      else keys.push(barcodeKey(upcA));
    }
  }
  return [...new Set(keys)];
}

/** What a shopper typed could be a barcode: 8, 12 or 13 digits (spaces allowed). */
export function looksLikeBarcode(typed: string): boolean {
  return /^(\d{8}|\d{12,13})$/.test(typed.replace(/\s/g, ''));
}

export { isValidBarcode };
