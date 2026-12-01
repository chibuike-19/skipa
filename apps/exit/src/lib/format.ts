// Times in West Africa Time (brief §5, packages/domain/time.ts); weights in kilograms with two
// decimals, as the exit scale shows them (EX-04).
import { BUSINESS_TZ, formatWatTime } from '@skipa/domain/time';

/** "14:39" in WAT. */
export const watTime = (iso: string | Date): string =>
  formatWatTime(typeof iso === 'string' ? new Date(iso) : iso);

const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: BUSINESS_TZ,
});

/** "Saturday 22 Nov" in WAT. */
export const watDay = (instant: Date): string => dayFormatter.format(instant).replace(',', '');

const twoDecimals = new Intl.NumberFormat('en-NG', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
});
const oneDecimal = new Intl.NumberFormat('en-NG', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  useGrouping: false,
});

/** 9420 → "9.42 kg" */
export const kg = (grams: number): string => `${twoDecimals.format(grams / 1000)} kg`;

/** A typed reading ("9.51") → grams (9510); null when it isn't a weight. */
export function gramsFrom(typed: string): number | null {
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(typed)) return null;
  const grams = Math.round(Number(typed) * 1000);
  return grams >= 1 ? grams : null;
}

/** ±band from the expected weight and its range: 9420, {9140, 9700} → "3%". */
export function tolerance(expected: number, range: { min: number; max: number }): string {
  const pct = ((range.max - expected) / expected) * 100;
  return `${String(Math.round(pct * 10) / 10)}%`;
}

/** Basis points as a signed percentage: 96 → "+1.0%", -850 → "−8.5%". */
export function deltaPercent(bps: number): string {
  const value = oneDecimal.format(Math.abs(bps) / 100);
  return bps < 0 ? `−${value}%` : `+${value}%`;
}

/**
 * Where a reading sits on the weight bar (ExitTools): the allowed band fills 35–65%, so the bar
 * shows up to half a band's width beyond each edge.
 */
export function barPosition(grams: number, range: { min: number; max: number }): number {
  const band = range.max - range.min;
  if (band <= 0) return 0.5;
  return 0.35 + ((grams - range.min) / band) * 0.3;
}
