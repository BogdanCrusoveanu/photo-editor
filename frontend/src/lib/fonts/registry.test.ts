import { describe, expect, test } from 'vitest';
import {
  BUILTIN_FONTS,
  cssFont,
  fitWeight,
  fontFor,
  hasBold,
  isFontReady,
  loadFont,
  weightRange
} from './registry.ts';

const own = { source: 'own', family: 'Gone' } as const;

describe('the fonts', () => {
  test('are the 14 built-in ones', () => {
    expect(BUILTIN_FONTS).toHaveLength(14);
  });

  test('a missing one is shown with Inter', () => {
    expect(fontFor(own).family).toBe('Inter');
    expect(cssFont({ font: own, size: 20, weight: 500, italic: false })).toBe(
      '500 20px "Inter Variable", sans-serif'
    );
  });

  test('CSS never asks for a thickness or a style that the font lacks', () => {
    const font = { source: 'builtin', family: 'Oswald' } as const;
    expect(cssFont({ font, size: 20, weight: 900, italic: true })).toBe(
      '700 20px "Oswald Variable", sans-serif'
    );
  });

  test('a font with fixed thicknesses offers only those', () => {
    const fixed = { ...BUILTIN_FONTS[0]!, weights: [400, 700] };
    expect(fitWeight(fixed, 500)).toBe(400);
    expect(fitWeight(fixed, 650)).toBe(700);
    expect(weightRange(fixed.weights)).toEqual({ min: 400, max: 700 });
    expect(hasBold({ ...fixed, weights: [400] })).toBe(false);
  });

  test('without a browser there is nothing to wait for', async () => {
    expect(isFontReady(own, 400, false, 'x')).toBe(true);
    await expect(loadFont(own, 400, false)).resolves.toBeUndefined();
  });
});
