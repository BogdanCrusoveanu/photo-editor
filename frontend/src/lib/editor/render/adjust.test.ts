import { describe, expect, test } from 'vitest';
import { adjustPixels, isNeutral, type Adjust } from './adjust.ts';

const zero: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

/** One pixel, see-through by half, after the change. */
function adjusted(rgb: [number, number, number], change: Partial<Adjust>) {
  const data = new Uint8ClampedArray([...rgb, 128]);
  adjustPixels(data, { ...zero, ...change });
  return [...data];
}

const colour: [number, number, number] = [200, 100, 50];

describe('adjustPixels', () => {
  test.each([
    ['brightness', -100, [0, 0, 0]],
    ['brightness', 0, [200, 100, 50]],
    ['brightness', 100, [255, 200, 100]],
    ['contrast', -100, [128, 128, 128]],
    ['contrast', 0, [200, 100, 50]],
    ['contrast', 100, [255, 72, 0]],
    // The grey of this colour is 117.65.
    ['saturation', -100, [118, 118, 118]],
    ['saturation', 0, [200, 100, 50]],
    ['saturation', 100, [255, 82, 0]],
    ['warmth', -100, [160, 100, 90]],
    ['warmth', 0, [200, 100, 50]],
    ['warmth', 100, [240, 100, 10]]
  ] as const)('%s at %i', (key, value, rgb) => {
    expect(adjusted(colour, { [key]: value })).toEqual([...rgb, 128]);
  });

  test('leaves transparency alone, whatever the values', () => {
    const data = new Uint8ClampedArray([10, 20, 30, 0, 40, 50, 60, 77, 70, 80, 90, 255]);
    adjustPixels(data, { brightness: 100, contrast: -100, saturation: 100, warmth: -100 });
    expect([data[3], data[7], data[11]]).toEqual([0, 77, 255]);
  });

  test('all zero is neutral', () => {
    expect(isNeutral(zero)).toBe(true);
    expect(isNeutral({ ...zero, warmth: 1 })).toBe(false);
  });
});
