// The finished picture, from the image and what the tools say. Pixel work only, without a canvas, so
// that the preview and the download cannot differ.

import { outlinePoints } from '#lib/doc/shapes.ts';
import type { ShapeSpec } from '#lib/doc/types.ts';
import { centred, inside, type Box } from './boxes.ts';

/** RGBA, not premultiplied, row by row. */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> };

export type Size = { width: number; height: number };

export type ComposeInput = {
  source: Pixels;
  /** One byte per pixel of the source, 255 = keep. */
  mask: Uint8Array;
  crop: Box;
  shape: ShapeSpec | null;
  /** Width per height of the shape, or `null` if it fills the crop. */
  shapeRatio: number | null;
  /** Where the shape was put by hand, or `null` for the middle. */
  placement: Box | null;
  /** The size of the result, or `null` to keep the size of what is cut out. */
  size: Size | null;
  trim: boolean;
};

/** How many lines are sampled per row of pixels, for a smooth edge. */
const SUBLINES = 4;

export function shapeBox({ crop, shapeRatio, placement }: ComposeInput): Box {
  return placement ? inside(placement, crop, shapeRatio) : centred(crop, shapeRatio);
}

/**
 * The part of the source that becomes the picture, or `null` if trimming leaves nothing: every pixel
 * is fully transparent.
 */
export function regionOf(input: ComposeInput): Box | null {
  const frame = input.shape ? shapeBox(input) : input.crop;
  if (!input.trim) return frame;

  const { source, mask, shape } = input;
  const covers = shape && coverage(shape, frame, { x: 0, y: 0 }, 1, 1, frame.w);
  let left = frame.w;
  let right = -1;
  let top = frame.h;
  let bottom = -1;
  for (let y = 0; y < frame.h; y++) {
    const row = covers?.(y);
    const start = (frame.y + y) * source.width + frame.x;
    for (let x = 0; x < frame.w; x++) {
      const i = start + x;
      let alpha = (source.data[i * 4 + 3]! * mask[i]!) / 255;
      if (row) alpha *= row[x]!;
      if (Math.round(alpha) === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < 0) return null;
  return { x: frame.x + left, y: frame.y + top, w: right - left + 1, h: bottom - top + 1 };
}

/**
 * The picture, or `null` if there is nothing in it. `region` is the part of the source to take, if it
 * is not the one that the input says.
 */
export function compose(input: ComposeInput, region = regionOf(input)): Pixels | null {
  if (!region) return null;
  const size = input.size ?? { width: region.w, height: region.h };
  const picture = resample(cut(input, region), size);

  if (input.shape) {
    const scaleX = size.width / region.w;
    const scaleY = size.height / region.h;
    const covers = coverage(input.shape, shapeBox(input), region, scaleX, scaleY, size.width);
    for (let y = 0; y < size.height; y++) {
      const row = covers(y);
      for (let x = 0; x < size.width; x++) {
        picture.data[(y * size.width + x) * 4 + 3]! *= row[x]!;
      }
    }
  }
  for (let i = 3; i < picture.data.length; i += 4) if (picture.data[i]! > 0) return picture;
  return null;
}

/** The region of the source, with the mask taken into its transparency. */
export function cut({ source, mask }: Pick<ComposeInput, 'source' | 'mask'>, region: Box): Pixels {
  const data = new Uint8ClampedArray(region.w * region.h * 4);
  for (let y = 0; y < region.h; y++) {
    const start = (region.y + y) * source.width + region.x;
    data.set(source.data.subarray(start * 4, (start + region.w) * 4), y * region.w * 4);
    for (let x = 0; x < region.w; x++) {
      const keep = mask[start + x]!;
      if (keep < 255) data[(y * region.w + x) * 4 + 3]! *= keep / 255;
    }
  }
  return { width: region.w, height: region.h, data };
}

/** The red over what is taken away, and how strong it is. */
const REMOVED = { colour: [255, 0, 0], strength: 0.4 };

/** The region of the source with nothing taken away: red lies over what the mask removes. */
export function markRemoved(
  { source, mask }: Pick<ComposeInput, 'source' | 'mask'>,
  region: Box
): Pixels {
  const data = new Uint8ClampedArray(region.w * region.h * 4);
  for (let y = 0; y < region.h; y++) {
    const start = (region.y + y) * source.width + region.x;
    data.set(source.data.subarray(start * 4, (start + region.w) * 4), y * region.w * 4);
    for (let x = 0; x < region.w; x++) {
      const keep = mask[start + x]!;
      if (keep === 255) continue;
      const red = REMOVED.strength * (1 - keep / 255);
      const i = (y * region.w + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c]! += (REMOVED.colour[c]! - data[i + c]!) * red;
    }
  }
  return { width: region.w, height: region.h, data };
}

/** Writes `part` into the picture, with its top left corner at (left, top). */
export function insert(picture: Pixels, part: Pixels, left: number, top: number) {
  const row = part.width * 4;
  for (let y = 0; y < part.height; y++) {
    const start = ((top + y) * picture.width + left) * 4;
    picture.data.set(part.data.subarray(y * row, (y + 1) * row), start);
  }
}

/**
 * How much of each pixel in a row is inside the shape, 0 to 1. The shape fills `box`, and the
 * picture starts at `origin` and has `scaleX` pixels for each of the source. The returned function
 * reuses its array.
 */
function coverage(
  shape: ShapeSpec,
  box: Box,
  origin: { x: number; y: number },
  scaleX: number,
  scaleY: number,
  width: number
): (y: number) => Float32Array {
  const points = outlinePoints(shape, box.w * scaleX, box.h * scaleY);
  const left = (box.x - origin.x) * scaleX;
  const top = (box.y - origin.y) * scaleY;
  const row = new Float32Array(width);
  const crossings: number[] = [];

  return (y) => {
    row.fill(0);
    for (let line = 0; line < SUBLINES; line++) {
      const at = y + (line + 0.5) / SUBLINES - top;
      crossings.length = 0;
      let a = points[points.length - 1]!;
      for (const b of points) {
        if (a.y > at !== b.y > at) {
          crossings.push(left + a.x + ((at - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
        a = b;
      }
      crossings.sort((p, q) => p - q);
      // Even-odd: inside between the first and the second, the third and the fourth, and so on.
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const from = Math.max(0, crossings[i]!);
        const to = Math.min(width, crossings[i + 1]!);
        for (let x = Math.floor(from); x < to; x++) {
          row[x]! += (Math.min(to, x + 1) - Math.max(from, x)) / SUBLINES;
        }
      }
    }
    // Sums of parts can miss 1 by a hair, which would make a full pixel a little see-through.
    for (let x = 0; x < width; x++) if (row[x]! > 0.999) row[x] = 1;
    return row;
  };
}

type Taps = { start: number; weights: number[] }[];

/** Which pixels make each new one, along one axis: an average to shrink, a blend to enlarge. */
function taps(from: number, to: number): Taps {
  const step = from / to;
  return Array.from({ length: to }, (_, i) => {
    if (to >= from) {
      const centre = Math.min(from - 1, Math.max(0, (i + 0.5) * step - 0.5));
      const start = Math.floor(centre);
      const part = centre - start;
      return { start, weights: part > 0 ? [1 - part, part] : [1] };
    }
    const low = i * step;
    const high = Math.min(from, (i + 1) * step);
    const start = Math.floor(low);
    const weights: number[] = [];
    for (let x = start; x < high - 1e-9; x++) {
      weights.push((Math.min(high, x + 1) - Math.max(low, x)) / step);
    }
    return { start, weights };
  });
}

/** Another size. Colours count by how opaque they are, so clear pixels leave no fringe. */
function resample(picture: Pixels, { width, height }: Size): Pixels {
  if (picture.width === width && picture.height === height) return picture;
  const across = taps(picture.width, width);
  const down = taps(picture.height, height);
  const data = new Uint8ClampedArray(width * height * 4);

  /** A row of the source at the new width, premultiplied. Rows are asked for in rising order. */
  const rows = new Map<number, Float32Array>();
  const rowAt = (y: number) => {
    let row = rows.get(y);
    if (row) return row;
    row = new Float32Array(width * 4);
    for (let x = 0; x < width; x++) {
      const { start, weights } = across[x]!;
      for (let k = 0; k < weights.length; k++) {
        const i = (y * picture.width + start + k) * 4;
        const alpha = picture.data[i + 3]! * weights[k]!;
        row[x * 4]! += picture.data[i]! * alpha;
        row[x * 4 + 1]! += picture.data[i + 1]! * alpha;
        row[x * 4 + 2]! += picture.data[i + 2]! * alpha;
        row[x * 4 + 3]! += alpha;
      }
    }
    rows.set(y, row);
    return row;
  };

  const sum = new Float32Array(width * 4);
  for (let y = 0; y < height; y++) {
    const { start, weights } = down[y]!;
    for (const old of rows.keys()) if (old < start) rows.delete(old);
    sum.fill(0);
    weights.forEach((weight, k) => {
      const row = rowAt(start + k);
      for (let i = 0; i < sum.length; i++) sum[i]! += row[i]! * weight;
    });
    for (let x = 0; x < width; x++) {
      const alpha = sum[x * 4 + 3]!;
      if (alpha <= 0) continue;
      const i = (y * width + x) * 4;
      data[i] = sum[x * 4]! / alpha;
      data[i + 1] = sum[x * 4 + 1]! / alpha;
      data[i + 2] = sum[x * 4 + 2]! / alpha;
      data[i + 3] = alpha;
    }
  }
  return { width, height, data };
}
