// What could be cut out of an image: its subjects as they are, and as clean shapes. Pure, so that the
// worker and the tests use the same.

import { outlinePoints, pointInShape } from '#lib/doc/shapes.ts';
import type { ShapeSpec } from '#lib/doc/types.ts';
import { centred, overlap, union, type Box } from './boxes.ts';
import type { Pixels } from './compose.ts';
import { applySelection, cornerSelect, DEFAULT_TOLERANCE } from './wand.ts';

export type Suggestion = {
  label: string;
  /** Around it, in pixels of the image. */
  box: Box;
  /** The outline as an SVG path, in pixels of the image. Even-odd: holes are part of it. */
  outline: string;
  use:
    | {
        kind: 'outline';
        /** The number of the area in `owner`, or `null` for all there is. */
        area: number | null;
      }
    | { kind: 'shape'; shape: ShapeSpec; ratio: number | null };
};

export type Analysis = {
  /** The size of the small copy that was looked at. */
  width: number;
  height: number;
  /** Per pixel of the copy, 1 if it is kept. */
  solid: Uint8Array;
  /** Per pixel of the copy, the number of the nearest area from 1, or 0 for one that is too small. */
  owner: Uint8Array;
  /** The one to show first comes first. */
  suggestions: Suggestion[];
};

/** `mask` is `null` if the image is transparent already where nothing is to be kept. */
export type Found = { mask: Uint8Array | null; analysis: Analysis };

const MAX_COPY_SIDE = 512;
/** From here on, a pixel belongs to the subject. */
const SPLIT = 128;
const UNDECIDED = { from: 64, to: 192, share: 0.3 };
const MIN_SHARE = 0.01;
const MAX_SHARE = 0.95;
const MAX_AREAS = 5;
/** How well a clean shape has to fit, and how much worse a simpler one may do. */
const MIN_FIT = 0.96;
const SAME_FIT = 0.005;
/** How much the sides of a circle may differ. */
const CIRCLE = 0.04;
/** A shape is compared at this many places across and down. */
const SAMPLES = 128;

/** Simpler ones first. */
const SHAPES: readonly { label: string; shape: ShapeSpec }[] = [
  { label: 'Rectangle', shape: { kind: 'rect', radius: 0 } },
  { label: 'Oval', shape: { kind: 'ellipse' } },
  ...[0.2, 0.4, 0.6, 0.8].map((radius) => ({
    label: 'Rounded',
    shape: { kind: 'rect', radius } as const
  })),
  { label: 'Triangle', shape: { kind: 'polygon', sides: 3 } },
  { label: 'Pentagon', shape: { kind: 'polygon', sides: 5 } },
  { label: 'Hexagon', shape: { kind: 'polygon', sides: 6 } },
  { label: 'Octagon', shape: { kind: 'polygon', sides: 8 } },
  { label: 'Star', shape: { kind: 'star', points: 5, inner: 0.4 } },
  { label: 'Heart', shape: { kind: 'heart' } }
];

/** For each of `from` pixels, which of `to` it falls into. */
const cells = (from: number, to: number) =>
  Uint16Array.from({ length: from }, (_, i) => Math.floor((i * to) / from));

/** Suggestions for a mask, 255 = keep, of `w` × `h` pixels. There may be none. */
export function suggest(mask: Uint8Array, w: number, h: number): Analysis {
  const scale = Math.min(1, MAX_COPY_SIDE / Math.max(w, h));
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  const across = cells(w, width);
  const down = cells(h, height);
  const solid = smallCopy(mask, w, h, width, height, across, down);
  const { owner, areas } = split(solid, width, height);
  const none = { width, height, solid, owner, suggestions: [] };

  const covered = areas.reduce((sum, { count }) => sum + count, 0) / solid.length;
  if (areas.length === 0 || covered < MIN_SHARE || covered > MAX_SHARE) return none;

  // Looked at in the full size: a thin line is undecided in the copy only, and boxes are exact.
  let subject = 0;
  let undecided = 0;
  const edges = areas.map(() => ({ left: w, right: -1, top: h, bottom: -1 }));
  for (let y = 0; y < h; y++) {
    const row = down[y]! * width;
    for (let x = 0; x < w; x++) {
      const keep = mask[y * w + x]!;
      if (keep < UNDECIDED.from) continue;
      const area = owner[row + across[x]!]!;
      if (area === 0) continue;
      subject++;
      if (keep <= UNDECIDED.to) undecided++;
      if (keep < SPLIT) continue;
      const edge = edges[area - 1]!;
      if (x < edge.left) edge.left = x;
      if (x > edge.right) edge.right = x;
      if (y < edge.top) edge.top = y;
      edge.bottom = y;
    }
  }
  if (undecided > subject * UNDECIDED.share) return none;

  const perX = w / width;
  const perY = h / height;
  const boxes = areas.map(({ box }, i) => {
    const { left, right, top, bottom } = edges[i]!;
    const exact = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
    // Not as far as a speck that the copy does not show.
    const x = Math.max(0, Math.floor((box.x - 1) * perX));
    const y = Math.max(0, Math.floor((box.y - 1) * perY));
    const near = {
      x,
      y,
      w: Math.min(w, Math.ceil((box.x + box.w + 1) * perX)) - x,
      h: Math.min(h, Math.ceil((box.y + box.h + 1) * perY)) - y
    };
    return overlap(exact, near) ?? near;
  });

  const outlineOf = (inside: (i: number) => boolean) => contour(inside, width, height, perX, perY);
  // All there is, also what is too small to be offered alone: it can be the dot of an i.
  const whole: Suggestion = {
    label: areas.length === 1 ? 'Subject' : 'Everything',
    box: boxes.reduce((a, b) => union(a, b)!, solidBox(solid, width, height, perX, perY)),
    outline: outlineOf((i) => solid[i] === 1),
    use: { kind: 'outline', area: null }
  };
  const suggestions = [whole];
  areas.forEach((area, i) => {
    const box = boxes[i]!;
    if (areas.length > 1) {
      suggestions.push({
        label: `Part ${i + 1}`,
        box,
        outline: outlineOf((k) => solid[k] === 1 && owner[k] === i + 1),
        use: { kind: 'outline', area: i + 1 }
      });
    }
    const filled = fillHoles(area.box, (k) => solid[k] === 1 && owner[k] === i + 1, width);
    const shape = cleanShape(box, (x, y) => {
      const cx = Math.floor(x / perX) - area.box.x;
      const cy = Math.floor(y / perY) - area.box.y;
      if (cx < 0 || cy < 0 || cx >= area.box.w || cy >= area.box.h) return false;
      return filled[cy * area.box.w + cx] === 1;
    });
    if (!shape) return;
    const name = shape.label;
    const taken = suggestions.filter(({ label }) => label.replace(/ \d+$/, '') === name).length;
    suggestions.push(taken ? { ...shape, label: `${name} ${taken + 1}` } : shape);
  });
  return { ...none, suggestions };
}

/** Around everything that is kept in the copy, in pixels of the image. */
function solidBox(solid: Uint8Array, width: number, height: number, perX: number, perY: number) {
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  solid.forEach((kept, i) => {
    if (!kept) return;
    const x = i % width;
    const y = Math.floor(i / width);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  });
  return { x: left * perX, y: top * perY, w: (right - left) * perX, h: (bottom - top) * perY };
}

/** A copy with fewer pixels: 1 where their average is part of the subject. */
function smallCopy(
  mask: Uint8Array,
  w: number,
  h: number,
  width: number,
  height: number,
  across: Uint16Array,
  down: Uint16Array
): Uint8Array {
  const sums = new Float64Array(width * height);
  const counts = new Uint32Array(width * height);
  for (let y = 0; y < h; y++) {
    const row = down[y]! * width;
    for (let x = 0; x < w; x++) {
      const i = row + across[x]!;
      sums[i]! += mask[y * w + x]!;
      counts[i]!++;
    }
  }
  return Uint8Array.from(sums, (sum, i) => (sum >= SPLIT * counts[i]! ? 1 : 0));
}

type Area = { count: number; box: Box };

/** The connected areas worth offering, largest first, and which of them each pixel is nearest to. */
function split(solid: Uint8Array, width: number, height: number) {
  const labels = new Int32Array(solid.length);
  const found: (Area & { label: number })[] = [];
  /** Every pixel once, those of an area before those around it. */
  const queue = new Int32Array(solid.length);
  let end = 0;
  for (let first = 0; first < solid.length; first++) {
    if (!solid[first] || labels[first]) continue;
    const label = found.length + 1;
    const start = end;
    let left = width;
    let right = 0;
    let top = height;
    let bottom = 0;
    labels[first] = label;
    queue[end++] = first;
    for (let at = start; at < end; at++) {
      const x = queue[at]! % width;
      const y = Math.floor(queue[at]! / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      // Pixels that touch at a corner are connected.
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (!solid[next] || labels[next]) continue;
          labels[next] = label;
          queue[end++] = next;
        }
      }
    }
    const box = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
    found.push({ label, count: end - start, box });
  }

  // From all areas at once outwards, so that the soft edge around an area goes with it.
  for (let at = 0; at < end; at++) {
    const i = queue[at]!;
    const x = i % width;
    const visit = (next: number) => {
      if (labels[next]) return;
      labels[next] = labels[i]!;
      queue[end++] = next;
    };
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i + width < solid.length) visit(i + width);
  }

  const areas = found
    .filter(({ count }) => count >= MIN_SHARE * solid.length)
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_AREAS);
  const numbers = new Uint8Array(found.length + 1);
  areas.forEach(({ label }, i) => (numbers[label] = i + 1));
  return { areas, owner: Uint8Array.from(labels, (label) => numbers[label]!) };
}

/** The part of the copy in `box`: 1 is the area, or a hole in it. */
function fillHoles(box: Box, inside: (i: number) => boolean, width: number): Uint8Array {
  const { w, h } = box;
  const filled = new Uint8Array(w * h).fill(1);
  const stack: number[] = [];
  const visit = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h || !filled[y * w + x]) return;
    if (inside((box.y + y) * width + box.x + x)) return;
    filled[y * w + x] = 0;
    stack.push(y * w + x);
  };
  // What can be reached from the border of the box is outside.
  for (let x = 0; x < w; x++) {
    visit(x, 0);
    visit(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    visit(0, y);
    visit(w - 1, y);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y - 1);
    visit(x, y + 1);
  }
  return filled;
}

/** What a shape covers when it is stretched over a box. Kept, because a heart takes a while. */
const covers = new Map<ShapeSpec, Uint8Array>();

function coverOf(shape: ShapeSpec, w: number, h: number): Uint8Array {
  // Only the corners of a rectangle depend on the size of the box.
  const fixed = shape.kind !== 'rect';
  const known = fixed && covers.get(shape);
  if (known) return known;
  const [across, down] = fixed ? [1, 1] : [w, h];
  const cover = Uint8Array.from({ length: SAMPLES * SAMPLES }, (_, i) => {
    const x = (((i % SAMPLES) + 0.5) / SAMPLES) * across;
    const y = ((Math.floor(i / SAMPLES) + 0.5) / SAMPLES) * down;
    return pointInShape(shape, across, down, x, y) ? 1 : 0;
  });
  if (fixed) covers.set(shape, cover);
  return cover;
}

/** The shape that fills `box` as the area does, if there is one. */
function cleanShape(box: Box, inside: (x: number, y: number) => boolean): Suggestion | null {
  const area = Uint8Array.from({ length: SAMPLES * SAMPLES }, (_, i) => {
    const x = box.x + (((i % SAMPLES) + 0.5) / SAMPLES) * box.w;
    const y = box.y + ((Math.floor(i / SAMPLES) + 0.5) / SAMPLES) * box.h;
    return inside(x, y) ? 1 : 0;
  });
  const fits = SHAPES.map(({ shape }) => {
    const cover = coverOf(shape, box.w, box.h);
    return likeness(
      area.length,
      (i) => area[i] === 1,
      (i) => cover[i] === 1
    );
  });
  const best = Math.max(...fits);
  if (best < MIN_FIT) return null;
  const { label, shape } =
    SHAPES[fits.findIndex((fit) => fit >= Math.max(MIN_FIT, best - SAME_FIT))]!;
  const round =
    shape.kind === 'ellipse' && Math.abs(box.w - box.h) < CIRCLE * Math.max(box.w, box.h);
  const ratio = round ? 1 : null;
  const place = centred(box, ratio);
  const points = outlinePoints(shape, place.w, place.h);
  return {
    label: round ? 'Circle' : label,
    box: place,
    outline: path(points.map(({ x, y }) => [place.x + x, place.y + y])),
    use: { kind: 'shape', shape, ratio }
  };
}

/** The common area per total area, over `length` places. */
function likeness(length: number, a: (i: number) => boolean, b: (i: number) => boolean): number {
  let common = 0;
  let total = 0;
  for (let i = 0; i < length; i++) {
    const inA = a(i);
    const inB = b(i);
    if (inA && inB) common++;
    if (inA || inB) total++;
  }
  return total === 0 ? 0 : common / total;
}

const path = (points: [number, number][]) =>
  `M${points.map(([x, y]) => `${+x.toFixed(1)} ${+y.toFixed(1)}`).join('L')}Z`;

/** To the right, down, to the left, up. */
const STEPS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1]
] as const;

/** The outline of some pixels of the copy, through the middle of each side, which rounds the steps. */
function contour(
  inside: (i: number) => boolean,
  width: number,
  height: number,
  perX: number,
  perY: number
): string {
  const at = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && inside(y * width + x);
  /** Per corner of the pixels, one bit for each direction in which a side starts there. */
  const starts = new Uint8Array((width + 1) * (height + 1));
  const corner = (x: number, y: number) => y * (width + 1) + x;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) starts[corner(x, y)]! |= 1;
      if (!at(x + 1, y)) starts[corner(x + 1, y)]! |= 2;
      if (!at(x, y + 1)) starts[corner(x + 1, y + 1)]! |= 4;
      if (!at(x - 1, y)) starts[corner(x, y + 1)]! |= 8;
    }
  }

  let all = '';
  for (let first = 0; first < starts.length; first++) {
    while (starts[first]) {
      const sides: { x: number; y: number; direction: number }[] = [];
      let x = first % (width + 1);
      let y = Math.floor(first / (width + 1));
      let direction = 0;
      do {
        const open = starts[corner(x, y)]!;
        // To the left first: pixels that touch at a corner have one outline.
        const turn = [3, 0, 1, 2].find((by) => open & (1 << ((direction + by) % 4)))!;
        direction = (direction + turn) % 4;
        starts[corner(x, y)] = open & ~(1 << direction);
        const [dx, dy] = STEPS[direction]!;
        sides.push({ x: x + dx / 2, y: y + dy / 2, direction });
        x += dx;
        y += dy;
      } while (corner(x, y) !== first);
      const corners = sides.filter(
        (side, i) =>
          side.direction !== sides.at(i - 1)!.direction ||
          side.direction !== sides[(i + 1) % sides.length]!.direction
      );
      all += path(corners.map((side) => [side.x * perX, side.y * perY]));
    }
  }
  return all;
}

/** The mask of `w` × `h` pixels with one area only. Without a mask, all of the image counts as kept. */
export function keepArea(
  { mask, analysis: { width, height, owner } }: Found,
  w: number,
  h: number,
  area: number
): Uint8Array {
  const keep = mask?.slice() ?? new Uint8Array(w * h).fill(255);
  const across = cells(w, width);
  const down = cells(h, height);
  for (let y = 0; y < h; y++) {
    const row = down[y]! * width;
    for (let x = 0; x < w; x++) if (owner[row + across[x]!] !== area) keep[y * w + x] = 0;
  }
  return keep;
}

const SAME_OUTLINE = 0.97;

/** Whether two shapes have one name. The corners of a rectangle may differ a little. */
function sameKind(a: ShapeSpec, b: ShapeSpec): boolean {
  if (a.kind === 'polygon' && b.kind === 'polygon') return a.sides === b.sides;
  if (a.kind === 'rect' && b.kind === 'rect') return a.radius > 0 === b.radius > 0;
  return a.kind === b.kind;
}

/** Whether two suggestions for one image look the same. */
export function alike(a: Suggestion, from: Analysis, b: Suggestion, other: Analysis): boolean {
  if (a.use.kind === 'shape' || b.use.kind === 'shape') {
    if (a.use.kind !== 'shape' || b.use.kind !== 'shape') return false;
    if (a.use.ratio !== b.use.ratio || !sameKind(a.use.shape, b.use.shape)) return false;
    const common = overlap(a.box, b.box);
    const size = (box: Box) => box.w * box.h;
    return !!common && size(common) >= SAME_OUTLINE * Math.max(size(a.box), size(b.box));
  }
  const inside = ({ area }: { area: number | null }, { solid, owner }: Analysis) => {
    return (i: number) => solid[i] === 1 && (area === null || owner[i] === area);
  };
  return likeness(from.solid.length, inside(a.use, from), inside(b.use, other)) >= SAME_OUTLINE;
}

/**
 * What the image itself tells: its own transparency, or a background of one colour. `null` if it has
 * neither, and then only the server can tell.
 */
export function look({ width, height, data }: Pixels): Found | null {
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < SPLIT) clear++;
  if (clear > MIN_SHARE * width * height) {
    const alpha = Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]!);
    return { mask: null, analysis: suggest(alpha, width, height) };
  }
  const whole = { x: 0, y: 0, w: width, h: height };
  const options = { tolerance: DEFAULT_TOLERANCE, contiguous: true };
  const background = cornerSelect(data, width, height, whole, options);
  if (!background) return null;
  const all = new Uint8Array(width * height).fill(255);
  const mask = applySelection(all, background.data, width, height, 'remove');
  return { mask, analysis: suggest(mask, width, height) };
}
