// The edge of a cutout: softer, further in or out, and without the colour of the old background.
// Pixel work only.

import type { Pixels } from './compose.ts';

export type Edges = {
  /** How wide the edge fades, in pixels of the image. */
  soft: number;
  /** How far the edge moves: below 0 it shrinks what is kept, above 0 it grows it. */
  shift: number;
};

export const MAX_SOFT = 10;
export const MAX_SHIFT = 10;

/**
 * How wide an edge can be: a half-transparent pixel further than this from a removed one is not part
 * of it, and no colour is carried further.
 */
const REACH = 24;

/**
 * The model is rarely quite sure: inside the subject it says 253 or so. Makes what is nearly kept or
 * nearly removed exactly that, in place.
 */
export function settle(mask: Uint8Array): Uint8Array {
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]! >= 250) mask[i] = 255;
    else if (mask[i]! <= 5) mask[i] = 0;
  }
  return mask;
}

/**
 * Goes through every row or every column of `from` and writes `filter` of it to `to`. The lines are
 * copies, so both may be the same array.
 */
function eachLine(
  from: Uint8Array,
  to: Uint8Array,
  width: number,
  height: number,
  down: boolean,
  filter: (line: Uint8Array, out: Uint8Array) => void
) {
  const count = down ? width : height;
  const length = down ? height : width;
  const stride = down ? width : 1;
  const line = new Uint8Array(length);
  const out = new Uint8Array(length);
  for (let n = 0; n < count; n++) {
    const start = down ? n : n * width;
    for (let i = 0; i < length; i++) line[i] = from[start + i * stride]!;
    filter(line, out);
    for (let i = 0; i < length; i++) to[start + i * stride] = out[i]!;
  }
}

/** The largest (or smallest) value within `radius` of each place, in a time that ignores `radius`. */
function extreme(radius: number, pick: (a: number, b: number) => number) {
  const size = 2 * radius + 1;
  return (line: Uint8Array, out: Uint8Array) => {
    const last = line.length - 1;
    // The line in blocks of `size`: what is best from the start of each block, and up to its end.
    const ahead = new Uint8Array(line.length);
    const behind = new Uint8Array(line.length);
    for (let i = 0; i <= last; i++) {
      ahead[i] = i % size === 0 ? line[i]! : pick(ahead[i - 1]!, line[i]!);
    }
    for (let i = last; i >= 0; i--) {
      behind[i] = i === last || (i + 1) % size === 0 ? line[i]! : pick(behind[i + 1]!, line[i]!);
    }
    // A window is as long as a block, so it is the end of one and the start of the next. Past the
    // ends of the line there is nothing to take, so the border of the image does not move the edge.
    for (let i = 0; i <= last; i++) {
      const from = i - radius;
      const to = Math.min(last, i + radius);
      // Cut off by the start of the line, the window is the start of the first block.
      if (from < 0) out[i] = ahead[to]!;
      // Cut off by its end, it can lie in one block, of which `ahead` would take too much.
      else if (Math.floor(from / size) === Math.floor(to / size)) out[i] = behind[from]!;
      else out[i] = pick(behind[from]!, ahead[to]!);
    }
  };
}

/** The average within `radius` of each place. The ends of the line are repeated past them. */
function average(radius: number) {
  const size = 2 * radius + 1;
  return (line: Uint8Array, out: Uint8Array) => {
    const last = line.length - 1;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += line[Math.min(last, Math.max(0, k))]!;
    for (let i = 0; i <= last; i++) {
      out[i] = Math.round(sum / size);
      sum += line[Math.min(last, i + radius + 1)]! - line[Math.max(0, i - radius)]!;
    }
  };
}

/** Moves the edge `by` pixels outwards, or inwards if `by` is below 0. */
export function shiftEdge(mask: Uint8Array, width: number, height: number, by: number): Uint8Array {
  const out = mask.slice();
  if (by === 0) return out;
  const filter = extreme(Math.abs(by), by > 0 ? Math.max : Math.min);
  eachLine(out, out, width, height, false, filter);
  eachLine(out, out, width, height, true, filter);
  return out;
}

/** Fades the edge over about `soft` pixels to each side. */
export function feather(mask: Uint8Array, width: number, height: number, soft: number): Uint8Array {
  const out = mask.slice();
  // Two passes make a smoother fade than one, and together they reach `soft` pixels.
  for (const radius of [Math.ceil(soft / 2), Math.floor(soft / 2)]) {
    if (radius === 0) continue;
    eachLine(out, out, width, height, false, average(radius));
    eachLine(out, out, width, height, true, average(radius));
  }
  return out;
}

/** The mask with both edge settings. It is the one given if they change nothing. */
export function refine(
  mask: Uint8Array,
  width: number,
  height: number,
  { soft, shift }: Edges
): Uint8Array {
  const moved = shift === 0 ? mask : shiftEdge(mask, width, height, shift);
  return soft === 0 ? moved : feather(moved, width, height, soft);
}

/**
 * The image in which every half-transparent pixel of the edge has the colour of the nearest fully
 * kept one (those inside the subject keep theirs), so that nothing of the old background shines through. Transparency stays as it is. It is
 * the image given if no pixel had to change.
 */
export function cleanFringe(source: Pixels, mask: Uint8Array): Pixels {
  // Without a removed pixel there is no edge, and nothing to work out.
  if (!mask.includes(0)) return source;
  const { width, height, data } = source;
  /** 0 where a removed pixel is close by. */
  const outside = shiftEdge(mask, width, height, -REACH);
  const soft = (i: number) => mask[i]! > 0 && mask[i]! < 255 && outside[i] === 0;
  const kept = (i: number) => mask[i] === 255 && data[i * 4 + 3] === 255;

  /** 1 for each pixel that has its colour. */
  const reached = new Uint8Array(mask.length);
  /** The pixels that are being reached, and the fully kept one each takes its colour from. */
  const found = new Map<number, { seed: number; distance: number }>();
  const consider = (i: number, seed: number) => {
    const distance =
      ((i % width) - (seed % width)) ** 2 + (Math.floor(i / width) - Math.floor(seed / width)) ** 2;
    const best = found.get(i);
    if (!best || distance < best.distance) found.set(i, { seed, distance });
  };
  const around = (i: number, visit: (next: number) => void) => {
    const x = i % width;
    const y = (i - x) / width;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
        visit(ny * width + nx);
      }
    }
  };

  // The first ring: half-transparent pixels that touch a fully kept one.
  for (let i = 0; i < mask.length; i++) {
    if (soft(i)) around(i, (next) => kept(next) && consider(i, next));
  }
  if (found.size === 0) return source;

  const cleaned = data.slice();
  // Ring by ring outwards, through half-transparent pixels only.
  for (let step = 0; step < REACH && found.size > 0; step++) {
    const ring = [...found];
    found.clear();
    for (const [i, { seed }] of ring) {
      reached[i] = 1;
      cleaned.set(data.subarray(seed * 4, seed * 4 + 3), i * 4);
    }
    for (const [i, { seed }] of ring) {
      around(i, (next) => !reached[next] && soft(next) && consider(next, seed));
    }
  }
  return { width, height, data: cleaned };
}

/** Of two masks, what both keep. */
export function smaller(a: Uint8Array, b: Uint8Array): Uint8Array {
  return a.map((keep, i) => Math.min(keep, b[i]!));
}
