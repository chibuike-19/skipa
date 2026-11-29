// Store theming at runtime (brief §9): the branch's server-checked BrandTokens become the brand
// slots on the store's screens only. Optional slots fall back to tints of the primary/accent.
import type { Schema } from '@skipa/api-client';
import type { BrandColours } from '@skipa/ui';

export type BrandTokens = Schema<'BrandTokens'>;

const tint = (colour: string, percent: number): string =>
  `color-mix(in srgb, ${colour} ${String(percent)}%, white)`;

export function brandColours(b: BrandTokens): BrandColours {
  return {
    primary: b.primary,
    primaryHover: b.primaryHover ?? b.primary,
    primaryPressed: b.primaryPressed ?? b.primary,
    onPrimary: b.onPrimary,
    primaryText: b.primaryText,
    primarySubtle: b.primarySubtle ?? tint(b.primary, 10),
    accent: b.accent,
    onAccent: b.onAccent,
    accentSubtle: b.accentSubtle ?? tint(b.accent, 12),
  };
}
