// Brightness, contrast, saturation and warmth, on the pixels themselves: `ctx.filter` is not reliable
// in Safari. Pure, so that the worker and the tests use the same.

import type { PhotoItem } from '#lib/doc/types.ts';

export type Adjust = PhotoItem['adjust'];

/** All zero: the original is shown, and there is nothing to work out. */
export const isNeutral = ({ brightness, contrast, saturation, warmth }: Adjust) =>
  brightness === 0 && contrast === 0 && saturation === 0 && warmth === 0;

/** How far red and blue move apart at a warmth of 100. */
const WARMTH = 40;

/**
 * Changes RGBA pixels in place, and leaves their transparency alone. In this order: brightness
 * multiplies (-100 is black, 100 twice as light), contrast spreads around the middle grey (-100 is
 * flat grey), saturation spreads around the grey of the pixel (-100 is black and white), and warmth
 * adds red and takes blue, or the other way round.
 */
export function adjustPixels(data: Uint8ClampedArray, adjust: Adjust) {
  if (isNeutral(adjust)) return;
  const light = 1 + adjust.brightness / 100;
  const spread = 1 + adjust.contrast / 100;
  // Brightness and contrast treat every channel alike, so 256 answers are enough.
  const tone = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    tone[v] = (Math.min(255, v * light) - 128) * spread + 128;
  }
  const colour = 1 + adjust.saturation / 100;
  const warm = (adjust.warmth / 100) * WARMTH;
  for (let i = 0; i < data.length; i += 4) {
    const r = tone[data[i]!]!;
    const g = tone[data[i + 1]!]!;
    const b = tone[data[i + 2]!]!;
    const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // The array rounds and keeps within 0 to 255.
    data[i] = grey + (r - grey) * colour + warm;
    data[i + 1] = grey + (g - grey) * colour;
    data[i + 2] = grey + (b - grey) * colour - warm;
  }
}
