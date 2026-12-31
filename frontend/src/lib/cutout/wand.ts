// The magic wand: finds the area of one colour. It says how strongly each pixel belongs to it, and
// never touches the image. Pure, so that the worker and the tests use the same.

import { grown, overlap, type Box } from './boxes.ts';

export type WandOptions = {
  /** 0 takes only the very same colour, 100 every colour. */
  tolerance: number;
  /** Only what is connected to the place of the click, not the colour everywhere. */
  contiguous: boolean;
};

export type WandMode = 'remove' | 'restore';

export type Selection = {
  /** One byte per pixel of the image: 255 is fully selected, less is the soft edge. */
  data: Uint8Array;
  /** Holds everything that is selected, or `null` if that is nothing. */
  box: Box | null;
};

export const DEFAULT_TOLERANCE = 10;

/** How far apart the colours of the corners may be to count as one background. */
const SAME_BACKGROUND = 0.05;
/** How many pixels past the tolerance the edge can be soft. */
const SOFT_RINGS = 4;
/** A smaller step than this between two pixels is a shade of the subject, not its edge. */
const EDGE_STEP = 0.02;
/** From here on, a pixel of the edge counts as subject only. */
const SOLID = 0.95;
/** At most 2 to this power colours are remembered with their distance, in 8 bytes each. */
const CACHE_BITS = 20;

type Colour = readonly [number, number, number, number];

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

/**
 * How far a colour is from the nearest of `targets`: 0 is the same, 1 is black and white. Measured in OKLab, where
 * equal distances look equal, with transparency as a fourth axis.
 */
function distanceTo(targets: Colour[]) {
  const lab = (r: number, g: number, b: number, a: number) => {
    const lr = LINEAR[r]!;
    const lg = LINEAR[g]!;
    const lb = LINEAR[b]!;
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    // The colour of a clear pixel means nothing.
    const part = a / 255;
    return [
      (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s) * part,
      (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s) * part,
      (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s) * part,
      part
    ] as const;
  };
  const all = targets.map((target) => lab(...target));
  return (r: number, g: number, b: number, a: number) => {
    const from = lab(r, g, b, a);
    let nearest = 1;
    for (const to of all) {
      nearest = Math.min(
        nearest,
        Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2], from[3] - to[3])
      );
    }
    return nearest;
  };
}

const colourAt = (data: Uint8ClampedArray, i: number): Colour => [
  data[i * 4]!,
  data[i * 4 + 1]!,
  data[i * 4 + 2]!,
  data[i * 4 + 3]!
];

/** The distance of each pixel, by its place. */
function distances(data: Uint8ClampedArray, targets: Colour[]): (i: number) => number {
  const distance = distanceTo(targets);
  // An image has far fewer colours than pixels. Each has one slot, which it may lose to another.
  const bits = Math.min(CACHE_BITS, Math.max(8, Math.ceil(Math.log2(data.length / 4))));
  /** The colour in the slot, plus one: 0 is empty. */
  const colours = new Int32Array(1 << bits);
  const known = new Float32Array(1 << bits);
  return (i) => {
    const o = i * 4;
    const r = data[o]!;
    const g = data[o + 1]!;
    const b = data[o + 2]!;
    const a = data[o + 3]!;
    if (a !== 255) return Math.fround(distance(r, g, b, a));
    const colour = ((r << 16) | (g << 8) | b) + 1;
    const slot = Math.imul(colour, 0x9e3779b1) >>> (32 - bits);
    if (colours[slot] !== colour) {
      colours[slot] = colour;
      known[slot] = distance(r, g, b, a);
    }
    return known[slot]!;
  };
}

/** What is close to one of the colours `targets`: around the pixels `seeds`, or everywhere. */
function select(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  targets: Colour[],
  seeds: number[],
  { tolerance, contiguous }: WandOptions
): Selection {
  const selected = new Uint8Array(width * height);
  // Rounded as the distances are, so that one of exactly the limit is within it.
  const limit = Math.fround(Math.min(100, Math.max(0, tolerance)) / 100);
  const distance = distances(data, targets);
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;

  if (contiguous) {
    // Whole runs of a row at a time. Only pixels within the tolerance get on the stack.
    const stack = seeds.filter((i) => distance(i) <= limit);
    while (stack.length) {
      const i = stack.pop()!;
      if (selected[i]) continue;
      const y = Math.floor(i / width);
      const start = y * width;
      const end = start + width - 1;
      let from = i;
      let to = i;
      while (from > start && !selected[from - 1] && distance(from - 1) <= limit) from--;
      while (to < end && !selected[to + 1] && distance(to + 1) <= limit) to++;
      selected.fill(255, from, to + 1);
      left = Math.min(left, from - start);
      right = Math.max(right, to - start);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const step of [-width, width]) {
        if (step < 0 ? y === 0 : y === height - 1) continue;
        let inRun = false;
        for (let k = from + step; k <= to + step; k++) {
          const fits = !selected[k] && distance(k) <= limit;
          if (fits && !inRun) stack.push(k);
          inRun = fits;
        }
      }
    }
  } else {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (distance(i) > limit) continue;
        selected[i] = 255;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
    }
  }
  if (right < 0) return { data: selected, box: null };
  const box = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  // They are nearly the same, so their average will do for the edge.
  const mean = (c: 0 | 1 | 2 | 3) => targets.reduce((sum, t) => sum + t[c], 0) / targets.length;
  const target = [mean(0), mean(1), mean(2), mean(3)] as const;
  softEdge(data, width, height, target, selected, box, distance, limit);
  return {
    data: selected,
    box: overlap(grown(box, SOFT_RINGS), { x: 0, y: 0, w: width, h: height })
  };
}

/**
 * Selects the pixels at the edge as far as they are still made of `target`: a grey pixel between a
 * white background and a black logo is half of each.
 */
function softEdge(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  target: Colour,
  selected: Uint8Array,
  box: Box,
  distance: (i: number) => number,
  limit: number
) {
  const around = (i: number, visit: (next: number) => void) => {
    const x = i % width;
    const y = (i - x) / width;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
        if (nx !== x || ny !== y) visit(ny * width + nx);
      }
    }
  };

  /** The colour of the subject at this pixel: uphill, away from `target`, until it is even. */
  const subject = (i: number) => {
    let at = i;
    let height = distance(i);
    for (let step = 0; step < SOFT_RINGS; step++) {
      let best = at;
      let highest = height + EDGE_STEP;
      around(at, (next) => {
        if (selected[next] === 255) return;
        const d = distance(next);
        if (d <= highest) return;
        highest = d;
        best = next;
      });
      if (best === at) break;
      at = best;
      height = highest;
    }
    return at;
  };

  /** How much of `target` is in the pixel, 0 to 1, if the rest is the subject. */
  const share = (i: number) => {
    const other = subject(i);
    if (other === i) return 0;
    // Premultiplied, which is how colours mix at an edge.
    const alpha = data[i * 4 + 3]! / 255;
    const targetAlpha = target[3] / 255;
    const otherAlpha = data[other * 4 + 3]! / 255;
    let along = (data[i * 4 + 3]! - target[3]) * (data[other * 4 + 3]! - target[3]);
    let length2 = (data[other * 4 + 3]! - target[3]) ** 2;
    for (let c = 0; c < 3; c++) {
      const base = target[c]! * targetAlpha;
      const whole = data[other * 4 + c]! * otherAlpha - base;
      along += (data[i * 4 + c]! * alpha - base) * whole;
      length2 += whole * whole;
    }
    const kept = length2 === 0 ? 1 : along / length2;
    return kept >= SOLID ? 0 : 1 - Math.max(0, kept);
  };

  // The first ring: what touches the selection.
  let ring: number[] = [];
  const area = overlap(grown(box, 1), { x: 0, y: 0, w: width, h: height })!;
  for (let y = area.y; y < area.y + area.h; y++) {
    const up = y > 0 ? -width : 0;
    const down = y < height - 1 ? width : 0;
    for (let x = area.x; x < area.x + area.w; x++) {
      const i = y * width + x;
      if (selected[i]) continue;
      const l = x > 0 ? i - 1 : i;
      const r = x < width - 1 ? i + 1 : i;
      if (
        selected[l] ||
        selected[r] ||
        selected[i + up] ||
        selected[i + down] ||
        selected[l + up] ||
        selected[r + up] ||
        selected[l + down] ||
        selected[r + down]
      ) {
        // Of the same colour, but not connected: behind a thin diagonal line, and no edge.
        if (distance(i) > limit) ring.push(i);
      }
    }
  }

  const strengths = new Map<number, number>();
  const seen = new Set(ring);
  for (let step = 0; step < SOFT_RINGS && ring.length; step++) {
    const next: number[] = [];
    for (const i of ring) {
      const strength = Math.round(255 * share(i));
      if (strength === 0) continue;
      strengths.set(i, strength);
      const d = distance(i);
      around(i, (n) => {
        if (selected[n] || seen.has(n) || distance(n) <= d) return;
        seen.add(n);
        next.push(n);
      });
    }
    ring = next;
  }
  // Only now, because the way uphill must not depend on the order.
  for (const [i, strength] of strengths) selected[i] = strength;
}

/**
 * The area with the colour at (x, y), both in pixels of the image. Its edge is soft. Nothing is
 * selected if the point is outside the image.
 */
export function floodSelect(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  options: WandOptions
): Selection {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (!(px >= 0 && py >= 0 && px < w && py < h)) return { data: new Uint8Array(w * h), box: null };
  const i = py * w + px;
  return select(pixels, w, h, [colourAt(pixels, i)], [i], options);
}

/** The same from all four corners of `area`, or `null` if their colours differ. What of
 * `area` is outside the image does not count. */
export function cornerSelect(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  area: Box,
  options: WandOptions
): Selection | null {
  const part = overlap(area, { x: 0, y: 0, w, h });
  if (!part) return null;
  const right = part.x + part.w - 1;
  const bottom = part.y + part.h - 1;
  const corners = [
    part.y * w + part.x,
    part.y * w + right,
    bottom * w + part.x,
    bottom * w + right
  ];
  const colours = corners.map((i) => colourAt(pixels, i));
  for (const colour of colours) {
    const distance = distanceTo([colour]);
    if (colours.some((other) => distance(...other) > SAME_BACKGROUND)) return null;
  }
  // One search for all of them: four would take four times as long.
  return select(pixels, w, h, colours, corners, options);
}

/** How far around a selection `applySelection` must see. */
export const SELECTION_REACH = SOFT_RINGS;

/**
 * The mask (255 = keep) after the selected part is removed or brought back. Both arrays hold the
 * same `width` × `height` pixels.
 */
export function applySelection(
  mask: Uint8Array,
  selected: Uint8Array,
  width: number,
  height: number,
  mode: WandMode
): Uint8Array {
  const next = mask.slice();
  if (mode === 'restore') {
    // Added, so that removing and restoring the same area leaves nothing of the edge behind.
    for (let i = 0; i < next.length; i++) next[i] = Math.min(255, mask[i]! + selected[i]!);
    return next;
  }
  for (let i = 0; i < next.length; i++) next[i] = Math.min(mask[i]!, 255 - selected[i]!);

  // Between two areas that are both removed, the soft pixels are the edge of nothing any more.
  const besideSubject = (x: number, y: number) => {
    const lastX = Math.min(width - 1, x + SOFT_RINGS);
    const lastY = Math.min(height - 1, y + SOFT_RINGS);
    for (let ny = Math.max(0, y - SOFT_RINGS); ny <= lastY; ny++) {
      for (let nx = Math.max(0, x - SOFT_RINGS); nx <= lastX; nx++) {
        const i = ny * width + nx;
        if (selected[i] === 0 && mask[i]! > 0) return true;
      }
    }
    return false;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const strength = selected[i]!;
      if (strength > 0 && strength < 255 && !besideSubject(x, y)) next[i] = 0;
    }
  }
  return next;
}
