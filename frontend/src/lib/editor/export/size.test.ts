import { describe, expect, test } from 'vitest';
import { fits, MAX_SIDE, outputSize, smallerWidth, widthLimits } from './size.ts';

const odd = { width: 1081, height: 767 };

describe('the size of an export', () => {
  test('is the design times the scale, in whole pixels', () => {
    expect(outputSize(odd, 1)).toEqual({ width: 1081, height: 767 });
    expect(outputSize(odd, 2)).toEqual({ width: 2162, height: 1534 });
    expect(outputSize(odd, 750 / odd.width)).toEqual({ width: 750, height: 532 });
  });

  test('has exactly the width that was asked for', () => {
    for (let width = 1; width <= 3000; width++) {
      expect(outputSize(odd, width / odd.width).width).toBe(width);
    }
  });

  test('stays within the largest side', () => {
    expect(fits({ width: 4096, height: 100 }, 2)).toBe(true);
    expect(fits({ width: 4097, height: 100 }, 2)).toBe(false);
    expect(fits({ width: 100, height: 3000 }, 3)).toBe(false);
  });

  test.each([odd, { width: 16, height: 8000 }, { width: 8000, height: 16 }])(
    'the limits of the width keep both sides possible for $width × $height',
    (doc) => {
      const { min, max } = widthLimits(doc);
      for (const width of [min, max]) {
        const size = outputSize(doc, width / doc.width);
        expect(size.height).toBeGreaterThanOrEqual(1);
        expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(MAX_SIDE);
      }
    }
  );

  test('a smaller width is offered, down to the smallest', () => {
    expect(smallerWidth(odd, 2000)).toBe(1500);
    expect(smallerWidth(odd, 1)).toBe(1);
  });
});
