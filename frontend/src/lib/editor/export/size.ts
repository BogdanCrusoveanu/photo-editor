// How many pixels an export has.

import type { DesignDoc } from '#lib/doc/types.ts';

/** The longest side that is exported. A browser may allow less, which shows when it is tried. */
export const MAX_SIDE = 8192;

type Box = Pick<DesignDoc, 'width' | 'height'>;

export const outputSize = ({ width, height }: Box, scale: number) => ({
  width: Math.max(1, Math.round(width * scale)),
  height: Math.max(1, Math.round(height * scale))
});

export function fits(doc: Box, scale: number) {
  const { width, height } = outputSize(doc, scale);
  return width <= MAX_SIDE && height <= MAX_SIDE;
}

/** The widths that keep both sides between 1 and `MAX_SIDE`. */
export function widthLimits({ width, height }: Box) {
  return {
    min: Math.max(1, Math.ceil(width / (2 * height))),
    max: Math.min(MAX_SIDE, Math.floor((MAX_SIDE * width) / height))
  };
}

/** The width to offer after the browser could not make an image this wide. */
export const smallerWidth = (doc: Box, width: number) =>
  Math.max(widthLimits(doc).min, Math.floor(width * 0.75));
