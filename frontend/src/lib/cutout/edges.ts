// The edge of a cutout: softer, further in or out, and without the colour of the old background.
// Pixel work only.

import { grown, overlap, type Box } from './boxes.ts';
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
 * 1 for each pixel with a removed one at most `REACH` away on both axes. Row by row in both
 * directions, because going down the columns is slow in a large image.
 */
function nearRemoved(mask: Uint8Array, width: number, height: number): Uint8Array {
  /** The same, but only along the row. */
  const inRow = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const start = y * width;
    for (let x = 0, since = REACH + 1; x < width; x++) {
      since = mask[start + x] === 0 ? 0 : since + 1;
      if (since <= REACH) inRow[start + x] = 1;
    }
    for (let x = width - 1, since = REACH + 1; x >= 0; x--) {
      since = mask[start + x] === 0 ? 0 : since + 1;
      if (since <= REACH) inRow[start + x] = 1;
    }
  }
  const near = new Uint8Array(mask.length);
  /** For each column, how many rows ago the last one was. */
  const since = new Int32Array(width);
  const pass = (y: number) => {
    const start = y * width;
    for (let x = 0; x < width; x++) {
      const rows = inRow[start + x] === 1 ? 0 : since[x]! + 1;
      since[x] = rows;
      if (rows <= REACH) near[start + x] = 1;
    }
  };
  since.fill(REACH + 1);
  for (let y = 0; y < height; y++) pass(y);
  since.fill(REACH + 1);
  for (let y = height - 1; y >= 0; y--) pass(y);
  return near;
}

/** Whether a removed pixel is at most `REACH` away from this one on both axes. Nearest rows first. */
function isNearRemoved(mask: Uint8Array, width: number, height: number, i: number): boolean {
  const x = i % width;
  const y = (i - x) / width;
  const left = Math.max(0, x - REACH);
  const right = Math.min(width - 1, x + REACH);
  for (let step = 0; step <= REACH; step++) {
    for (const row of step === 0 ? [y] : [y - step, y + step]) {
      if (row < 0 || row >= height) continue;
      for (let k = row * width + left; k <= row * width + right; k++)
        if (mask[k] === 0) return true;
    }
  }
  return false;
}

/** Fewer than one half-transparent pixel in so many are looked at one by one. */
const FEW = 500;

/** The half-transparent pixels of the edge, in rising order. */
function edgePixels(mask: Uint8Array, width: number, height: number): number[] {
  const soft: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]! > 0 && mask[i]! < 255) soft.push(i);
  if (soft.length < mask.length / FEW) {
    return soft.filter((i) => isNearRemoved(mask, width, height, i));
  }
  const near = nearRemoved(mask, width, height);
  return soft.filter((i) => near[i] === 1);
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
  const edge = edgePixels(mask, width, height);
  if (edge.length === 0) return source;
  /** 1 for each pixel of the edge. */
  const isEdge = new Uint8Array(mask.length);
  for (const i of edge) isEdge[i] = 1;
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
  for (const i of edge) around(i, (next) => kept(next) && consider(i, next));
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
      around(i, (next) => !reached[next] && isEdge[next] === 1 && consider(next, seed));
    }
  }
  return { width, height, data: cleaned };
}

/** How far a change of the mask can reach in the refined one. */
const spread = ({ soft, shift }: Edges) => soft + Math.abs(shift);

/** How far a change of the refined mask can reach in the cleaned image: out to it and back. */
const FRINGE = 2 * REACH + 1;

/** How far a change of the mask can reach in the picture. */
export const reachOf = (edges: Edges) => spread(edges) + FRINGE;

/** A box of an image with `channels` bytes per pixel. All of it is the array itself, not a copy. */
function take<T extends Uint8Array | Uint8ClampedArray<ArrayBuffer>>(
  data: T,
  width: number,
  box: Box,
  channels: number
): T {
  if (box.w * box.h * channels === data.length) return data;
  const part = new (data.constructor as new (length: number) => T)(box.w * box.h * channels);
  for (let y = 0; y < box.h; y++) {
    const start = ((box.y + y) * width + box.x) * channels;
    part.set(data.subarray(start, start + box.w * channels), y * box.w * channels);
  }
  return part;
}

/** Copies `inner` from `part`, which holds `outer`, to its place in `data`. */
function place(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  part: Uint8Array | Uint8ClampedArray,
  outer: Box,
  inner: Box,
  channels: number
) {
  for (let y = inner.y; y < inner.y + inner.h; y++) {
    const from = ((y - outer.y) * outer.w + inner.x - outer.x) * channels;
    const to = (y * width + inner.x) * channels;
    data.set(part.subarray(from, from + inner.w * channels), to);
  }
}

/** `box` and what is `by` pixels around it, as far as the image goes. */
const near = (box: Box, by: number, width: number, height: number) =>
  overlap(grown(box, by), { x: 0, y: 0, w: width, h: height })!;

/**
 * Brings `refined`, made earlier by `refine`, up to date after `mask` changed inside `box`. The
 * result is the same as doing all of it again, for the price of the box.
 */
export function refineBox(
  refined: Uint8Array,
  mask: Uint8Array,
  width: number,
  height: number,
  edges: Edges,
  box: Box
) {
  const inner = near(box, spread(edges), width, height);
  const outer = near(inner, spread(edges), width, height);
  const part = refine(take(mask, width, outer, 1), outer.w, outer.h, edges);
  place(refined, width, part, outer, inner, 1);
}

/** The same for `cleaned`, made by `cleanFringe`, after the refined `mask` changed inside `box`. */
export function cleanBox(cleaned: Pixels, source: Pixels, mask: Uint8Array, box: Box) {
  const { width, height } = source;
  const inner = near(box, FRINGE, width, height);
  const outer = near(inner, FRINGE, width, height);
  const part = cleanFringe(
    { width: outer.w, height: outer.h, data: take(source.data, width, outer, 4) },
    take(mask, width, outer, 1)
  );
  place(cleaned.data, width, part.data, outer, inner, 4);
}

/** How far a refined mask differs around a changed box. */
export const refinedBox = (box: Box, edges: Edges) => grown(box, spread(edges));

/** Of two masks, what both keep. */
export function smaller(a: Uint8Array, b: Uint8Array): Uint8Array {
  return a.map((keep, i) => Math.min(keep, b[i]!));
}
