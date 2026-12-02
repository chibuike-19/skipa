import { describe, expect, it } from 'vitest';

import {
  AA,
  ColourError,
  contrastRatio,
  contrastReport,
  darkenUntil,
  deriveSlots,
  displayRatio,
  INK,
  isHex,
  PAPER,
  parseHex,
  scale,
  tint,
  toHex,
  WHITE,
} from './contrast.ts';

describe('colour basics', () => {
  it('parses and formats #RRGGBB', () => {
    expect(parseHex('#7a1f4a')).toEqual([122, 31, 74]);
    expect(toHex([122, 31, 74])).toBe('#7A1F4A');
    expect(toHex([300, -4, 74.6])).toBe('#FF004B');
    expect(isHex('#abcdef')).toBe(true);
    expect(isHex('abcdef')).toBe(false);
    expect(() => parseHex('#FFF')).toThrow(ColourError);
  });

  it('computes WCAG contrast', () => {
    expect(contrastRatio(WHITE, '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
    expect(contrastRatio('#767676', WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(displayRatio(4.499)).toBe(4.49);
  });
});

describe('slots match the design canvas (tokens.css v1.1)', () => {
  it.each([
    // [primary, accent, tokens from tokens.css [data-brand=…]]
    [
      '#7A1F4A',
      '#F2B705',
      {
        primaryHover: '#691B40',
        primaryPressed: '#581635',
        onPrimary: '#FFFFFF',
        primaryText: '#7A1F4A',
        primarySubtle: '#F2E9ED',
        onAccent: '#23190F',
        accentSubtle: '#FEF8E6',
      },
    ],
    [
      '#B3400F',
      '#1D6F8A',
      {
        primaryHover: '#9A370D',
        primaryPressed: '#812E0B',
        onPrimary: '#FFFFFF',
        primaryText: '#B3400F',
        primarySubtle: '#F7ECE7',
        onAccent: '#FFFFFF',
        accentSubtle: '#E8F1F3',
      },
    ],
    [
      '#23336B',
      '#E8A317',
      {
        primaryHover: '#1E2C5C',
        primaryPressed: '#19254D',
        onPrimary: '#FFFFFF',
        primaryText: '#23336B',
        primarySubtle: '#E9EBF0',
        onAccent: '#23190F',
        accentSubtle: '#FDF6E8',
      },
    ],
  ])('%s / %s', (primary, accent, expected) => {
    const slots = deriveSlots(primary, accent);
    expect(slots).toMatchObject({ primary, accent, ...expected });
    expect(contrastReport(slots).passes).toBe(true);
  });

  it('scale and tint are per channel', () => {
    expect(scale('#7A1F4A', 0.86)).toBe('#691B40');
    expect(tint('#7A1F4A', 0.1)).toBe('#F2E9ED');
  });
});

describe('contrast report (BR-04)', () => {
  it('blocks a light primary and suggests the nearest readable shade of the same colour', () => {
    const report = contrastReport(deriveSlots('#F2C94C', '#F2B705'));
    expect(report.passes).toBe(false);
    const primary = report.pairs.find((p) => p.name === 'onPrimary/primary');
    expect(primary).toMatchObject({ passes: false, required: AA });
    expect(primary?.ratio).toBeCloseTo(1.58, 2);
    const suggested = primary?.suggested ?? '';
    expect(isHex(suggested)).toBe(true);
    expect(contrastRatio(WHITE, suggested)).toBeGreaterThanOrEqual(AA);
    // The suggestion itself publishes.
    expect(contrastReport(deriveSlots(suggested, '#F2B705')).passes).toBe(true);
    // A dark accent text is fine on a yellow accent.
    expect(report.pairs.find((p) => p.name === 'onAccent/accent')?.passes).toBe(true);
  });

  it('brand text is darkened until it reads on white, the page and the subtle tint', () => {
    const slots = deriveSlots('#F2C94C', '#1D6F8A');
    for (const background of [WHITE, PAPER, slots.primarySubtle])
      expect(contrastRatio(slots.primaryText, background)).toBeGreaterThanOrEqual(AA);
  });

  it('a mid-tone accent where neither white nor ink reads fails with a suggestion', () => {
    const report = contrastReport(deriveSlots('#23336B', '#808080'));
    const accent = report.pairs.find((p) => p.name === 'onAccent/accent');
    expect(accent?.passes).toBe(false);
    expect(contrastRatio(WHITE, accent?.suggested ?? '')).toBeGreaterThanOrEqual(AA);
  });

  it('darkenUntil keeps a colour that passes and handles saturated colours out of gamut', () => {
    expect(darkenUntil('#23336B', WHITE)).toBe('#23336B');
    for (const c of ['#00FF00', '#FFFF00', '#00FFFF', '#FF00FF'])
      expect(contrastRatio(darkenUntil(c, WHITE), WHITE)).toBeGreaterThanOrEqual(AA);
    // Darkening can never make white read on ink: the search ends at black.
    expect(darkenUntil('#FFFFFF', INK, 21)).toBe('#000000');
  });
});
