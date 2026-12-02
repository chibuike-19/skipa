// Store brand colours (BR-02, BR-04, BR-06; AD §6.13, §8.7). One source for the server (publish is
// blocked unless the report passes) and the branding editor (live warnings and the suggested
// shade). Pure functions, no dependencies.
//
// Slots follow the design canvas (tokens.css v1.1, which wins over the PRD, AD-01): hover and
// pressed are the colour with each sRGB channel × 0.86 and × 0.72; subtle tints are 10% of the
// colour on white. Text on the primary is always white (SD-Branding: "White text on … is hard to
// read"); text on the accent is white or ink, whichever reads. A colour that fails gets a
// suggested shade: the same hue, darker in OKLCH until white text reaches 4.5:1.

export const WHITE = '#FFFFFF';
/** --ink: body text and dark text on light store colours. */
export const INK = '#23190F';
/** --paper: the page background behind brand text. */
export const PAPER = '#FBF5EA';
/** WCAG 2.2 AA for normal text; buttons, headers and links all use normal-size text. */
export const AA = 4.5;

const HEX = /^#[0-9A-F]{6}$/;

export type Rgb = readonly [number, number, number];

export class ColourError extends Error {
  override name = 'ColourError';
}

/** '#7A1F4A' (upper case, as stored) → [122, 31, 74]. Lower case input is accepted. */
export function parseHex(hex: string): Rgb {
  const upper = hex.toUpperCase();
  if (!HEX.test(upper)) throw new ColourError(`not a #RRGGBB colour: ${hex}`);
  return [
    Number.parseInt(upper.slice(1, 3), 16),
    Number.parseInt(upper.slice(3, 5), 16),
    Number.parseInt(upper.slice(5, 7), 16),
  ];
}

const clamp255 = (v: number) => Math.min(255, Math.max(0, Math.round(v)));

export function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => clamp255(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function isHex(value: string): boolean {
  return HEX.test(value.toUpperCase());
}

// ---- WCAG contrast ------------------------------------------------------------------------------

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** WCAG contrast ratio, 1–21, unrounded. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Rounded down to 2 decimals, so a shown 4.50 always really passes. */
export const displayRatio = (ratio: number) => Math.floor(ratio * 100) / 100;

// ---- canvas slot formulas -----------------------------------------------------------------------

/** Each channel × factor (hover 0.86, pressed 0.72), rounded: tokens.css v1.1. */
export function scale(hex: string, factor: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex([r * factor, g * factor, b * factor]);
}

/** `share` of the colour over white (subtle backgrounds use 0.1). */
export function tint(hex: string, share: number): string {
  const [r, g, b] = parseHex(hex);
  const mix = (c: number) => 255 * (1 - share) + c * share;
  return toHex([mix(r), mix(g), mix(b)]);
}

// ---- OKLCH, for the suggested shade -------------------------------------------------------------

type Lch = { l: number; c: number; h: number };

const fromLinear = (v: number) =>
  255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);

function toOklch(hex: string): Lch {
  const [r, g, b] = parseHex(hex).map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

/** Linear sRGB of an OKLCH colour (may be out of gamut: components outside 0–1). */
function oklchToLinear({ l: L, c, h }: Lch): [number, number, number] {
  const A = c * Math.cos(h);
  const B = c * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = (lin: readonly number[]) => lin.every((v) => v >= -1e-6 && v <= 1 + 1e-6);

/** The OKLCH colour as hex, lowering chroma (hue and lightness kept) until it fits sRGB. */
function fromOklch(lch: Lch): string {
  let lin = oklchToLinear(lch);
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = lch.c;
    for (let i = 0; i < 24; i += 1) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear({ ...lch, c: mid }))) lo = mid;
      else hi = mid;
    }
    lin = oklchToLinear({ ...lch, c: lo });
  }
  return toHex(lin.map(fromLinear) as unknown as Rgb);
}

/**
 * The colour darkened in OKLCH lightness (same hue) until its contrast with `against` (white text
 * on it, or it as text on a light background) reaches `required`. The colour itself if it does.
 */
export function darkenUntil(hex: string, against: string, required: number = AA): string {
  const start = toHex(parseHex(hex));
  if (contrastRatio(start, against) >= required) return start;
  const lch = toOklch(start);
  for (let l = lch.l - 0.005; l > 0; l -= 0.005) {
    const candidate = fromOklch({ ...lch, l });
    if (contrastRatio(candidate, against) >= required) return candidate;
  }
  return '#000000';
}

// ---- brand slots and the contrast report --------------------------------------------------------

export interface BrandSlots {
  primary: string;
  primaryHover: string;
  primaryPressed: string;
  onPrimary: string;
  primaryText: string;
  primarySubtle: string;
  accent: string;
  onAccent: string;
  accentSubtle: string;
}

export interface ContrastPair {
  /** `<text slot>/<background slot>`, e.g. 'onPrimary/primary'. */
  name: string;
  ratio: number;
  required: number;
  passes: boolean;
  /** For a failing store colour: the nearest shade that passes. */
  suggested: string | null;
}

export interface ContrastReport {
  passes: boolean;
  pairs: ContrastPair[];
}

/** Text on the accent: white if it reads, else ink if it reads, else whichever reads better. */
function textOn(background: string): string {
  const white = contrastRatio(WHITE, background);
  if (white >= AA) return WHITE;
  const ink = contrastRatio(INK, background);
  if (ink >= AA) return INK;
  return white >= ink ? WHITE : INK;
}

/** Brand slots for a store's primary and accent colours (BR-02). */
export function deriveSlots(primaryColor: string, accentColor: string): BrandSlots {
  const primary = toHex(parseHex(primaryColor));
  const accent = toHex(parseHex(accentColor));
  const primarySubtle = tint(primary, 0.1);
  // Brand-coloured text must read on white, on the page and on the subtle tint.
  let primaryText = primary;
  for (const background of [WHITE, PAPER, primarySubtle])
    primaryText = darkenUntil(primaryText, background);
  return {
    primary,
    primaryHover: scale(primary, 0.86),
    primaryPressed: scale(primary, 0.72),
    onPrimary: WHITE,
    primaryText,
    primarySubtle,
    accent,
    onAccent: textOn(accent),
    accentSubtle: tint(accent, 0.1),
  };
}

/** Every text/background pair the store's colours appear in (BR-04). */
export function contrastReport(slots: BrandSlots): ContrastReport {
  const suggestPrimary = darkenUntil(slots.primary, WHITE);
  const suggestAccent = darkenUntil(slots.accent, WHITE);
  const pair = (
    name: string,
    text: string,
    background: string,
    suggested: string | null,
  ): ContrastPair => {
    const ratio = contrastRatio(text, background);
    const passes = ratio >= AA;
    return {
      name,
      ratio: displayRatio(ratio),
      required: AA,
      passes,
      suggested: passes ? null : suggested,
    };
  };
  const pairs = [
    pair('onPrimary/primary', slots.onPrimary, slots.primary, suggestPrimary),
    pair('onPrimary/primaryHover', slots.onPrimary, slots.primaryHover, suggestPrimary),
    pair('onPrimary/primaryPressed', slots.onPrimary, slots.primaryPressed, suggestPrimary),
    pair('primaryText/surface', slots.primaryText, WHITE, suggestPrimary),
    pair('primaryText/page', slots.primaryText, PAPER, suggestPrimary),
    pair('primaryText/primarySubtle', slots.primaryText, slots.primarySubtle, suggestPrimary),
    pair('onAccent/accent', slots.onAccent, slots.accent, suggestAccent),
  ];
  return { passes: pairs.every((p) => p.passes), pairs };
}
