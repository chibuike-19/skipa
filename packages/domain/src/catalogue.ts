// Catalogue rules shared by the API and the dashboards (PRD 7, CT-01–09, SH-11–12, 12.4).
// Prices and stock come from the POS only (PO-01); these rules decide what a shopper may scan.

export type CheckLevel = 'standard' | 'extra';

/**
 * EAN-8, UPC-A (12) and EAN-13 with a valid GS1 check digit. Used to validate imported files;
 * readiness only needs a barcode in the stored format (products.barcode CHECK), because a store's
 * POS may hold in-house codes that are not GS1.
 */
export function isValidBarcode(barcode: string): boolean {
  if (!/^(\d{8}|\d{12,13})$/.test(barcode)) return false;
  // Digits only (checked above), so code units are safe.
  const digits = Array.from({ length: barcode.length }, (_, i) => Number(barcode.charAt(i)));
  const check = digits.pop() ?? -1;
  // Weights 3,1,3,1… from the right of the payload.
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const fromRight = digits.length - 1 - i;
    sum += (digits[i] ?? 0) * (fromRight % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10 === check;
}

/** Why a product can or cannot be sold through Skipa (contract: Product.readiness). */
export type Readiness =
  | 'ready'
  | 'missing_barcode'
  | 'sold_by_weight'
  | 'variable_price'
  | 'missing_weight'
  | 'till_only'
  | 'category_off'
  | 'price_stale';

export interface ReadinessInput {
  barcode: string | null;
  weightGrams: number | null;
  soldByWeight: boolean;
  variablePrice: boolean;
  soldThroughSkipa: boolean;
  /** The product's category is switched on at the branch (CT-01). */
  categoryActive: boolean;
  /** Price older than the branch's stale_price_hours (12.4). */
  priceStale: boolean;
}

/**
 * The first rule that stops a sale, in order: things only the POS or the store can fix about the
 * product itself (CT-05, CT-07), then the store's choices (till-only, category off), then a stale
 * price. Missing weight and till-only are never sellable (CT acceptance criteria).
 */
export function readiness(p: ReadinessInput): Readiness {
  if (p.barcode === null) return 'missing_barcode';
  if (p.soldByWeight) return 'sold_by_weight';
  if (p.variablePrice) return 'variable_price';
  if (p.weightGrams === null) return 'missing_weight';
  if (!p.soldThroughSkipa) return 'till_only';
  if (!p.categoryActive) return 'category_off';
  if (p.priceStale) return 'price_stale';
  return 'ready';
}

/** What the shopper app shows when a product is scanned (contract: CatalogueProduct.status). */
export type CatalogueStatus =
  'available' | 'till_only' | 'category_off' | 'price_updating' | 'not_ready';

export function catalogueStatus(r: Readiness): CatalogueStatus {
  switch (r) {
    case 'ready':
      return 'available';
    case 'till_only':
      return 'till_only';
    case 'category_off':
      return 'category_off';
    case 'price_stale':
      return 'price_updating';
    default:
      return 'not_ready';
  }
}

export function isPriceStale(syncedAt: Date, staleHours: number, now: Date): boolean {
  return now.getTime() - syncedAt.getTime() > staleHours * 3_600_000;
}

/**
 * Whether a product needs extra checks wherever it goes: it is marked extra checks, or it comes
 * from a standard category whose level is extra (an alcoholic drink). Custom categories do not pass
 * "extra" on: an ordinary product that passed through one stays ordinary.
 */
export function needsExtraChecks(p: {
  extraChecks: boolean;
  from: { kind: 'standard' | 'custom'; level: CheckLevel; floor: CheckLevel } | null;
}): boolean {
  if (p.extraChecks) return true;
  return (
    p.from !== null &&
    p.from.kind === 'standard' &&
    (p.from.level === 'extra' || p.from.floor === 'extra')
  );
}

/**
 * CT-03: the lowest check level a category may have. It becomes extra once the category holds a
 * product that needs extra checks, and never goes back down.
 */
export function checkLevelFloor(input: {
  currentFloor: CheckLevel;
  products: readonly { needsExtraChecks: boolean }[];
}): CheckLevel {
  if (input.currentFloor === 'extra') return 'extra';
  return input.products.some((p) => p.needsExtraChecks) ? 'extra' : 'standard';
}

/** A requested level may not go below the floor. */
export function allowedCheckLevel(requested: CheckLevel, floor: CheckLevel): boolean {
  return !(floor === 'extra' && requested === 'standard');
}
