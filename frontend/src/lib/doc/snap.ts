// Where a box that is moved or resized comes to rest against other items and the design, and the
// guide lines that say why. All in design pixels. Turned items take part with their bounding box.

import type { Box } from './geometry.ts';

/** How close an edge must be to snap, in CSS pixels. Divide by the zoom for design pixels. */
export const SNAP_DISTANCE = 6;

export type Axis = 'x' | 'y';

export type Guide =
  /** A line that edges or centres share. With axis `x` it is upright, at that x. */
  | { kind: 'line'; axis: Axis; at: number; from: number; to: number }
  /** One of several equal gaps. With axis `x` it goes from x `from` to x `to`, at the height `at`. */
  | { kind: 'gap'; axis: Axis; at: number; from: number; to: number };

/** A line to snap to, and how far what it belongs to goes along it. */
type Line = { at: number; from: number; to: number; rank: number };

/** What can be snapped to, collected once when a drag starts. */
export type SnapTargets = {
  lines: Record<Axis, Line[]>;
  /** The boxes of the other items, in the order in which they begin on each axis. */
  boxes: Record<Axis, Box[]>;
};

/** Which of two equally near matches wins: the lower one. */
const DESIGN_CENTRE = 0;
const LINE = 1;
const GAP = 2;

/** Distances that differ by less are the same: positions are kept to 0.01. */
const SAME = 0.01;

const SIZE = { x: 'w', y: 'h' } as const;
const CROSS = { x: 'y', y: 'x' } as const;

export function snapTargets(
  design: { width: number; height: number },
  others: readonly Box[]
): SnapTargets {
  const along = (axis: Axis): Line[] => {
    const cross = CROSS[axis];
    const length = axis === 'x' ? design.width : design.height;
    const height = axis === 'x' ? design.height : design.width;
    const lines = [0, length / 2, length].map((at, i) => ({
      at,
      from: 0,
      to: height,
      rank: i === 1 ? DESIGN_CENTRE : LINE
    }));
    for (const box of others) {
      const from = box[cross];
      const to = from + box[SIZE[cross]];
      for (const share of [0, 0.5, 1]) {
        lines.push({ at: box[axis] + share * box[SIZE[axis]], from, to, rank: LINE });
      }
    }
    return lines;
  };
  return {
    lines: { x: along('x'), y: along('y') },
    boxes: { x: others.toSorted((a, b) => a.x - b.x), y: others.toSorted((a, b) => a.y - b.y) }
  };
}

/** Boxes that follow each other without a gap on one axis, and how far they go on the other. */
type Run = { min: number; max: number; low: number; high: number };

/** What stands in one row (or column) with the moving box, as runs from the start of the axis. */
function runsBeside(box: Box, targets: SnapTargets, axis: Axis): Run[] {
  const cross = CROSS[axis];
  const runs: Run[] = [];
  for (const other of targets.boxes[axis]) {
    const low = other[cross];
    const high = low + other[SIZE[cross]];
    if (high <= box[cross] || low >= box[cross] + box[SIZE[cross]]) continue;
    const min = other[axis];
    const max = min + other[SIZE[axis]];
    const last = runs.at(-1);
    if (last && min <= last.max) {
      last.max = Math.max(last.max, max);
      last.low = Math.min(last.low, low);
      last.high = Math.max(last.high, high);
    } else {
      runs.push({ min, max, low, high });
    }
  }
  return runs;
}

/** A gap between two neighbours, where one of them may be the moving box. */
type Between = [before: Run | 'moving', after: Run | 'moving'];

type Match = { by: number; rank: number } & ({ line: Line } | { gaps: Between[] });

/** Every way to make the gaps next to the moving box the same as each other, or as a neighbour's. */
function gapMatches(box: Box, targets: SnapTargets, axis: Axis): Match[] {
  const runs = runsBeside(box, targets, axis);
  const at = box[axis];
  const size = box[SIZE[axis]];
  const matches: Match[] = [];
  const add = (start: number, gaps: Between[]) => matches.push({ by: start - at, rank: GAP, gaps });

  for (let i = 0; i + 1 < runs.length; i++) {
    const first = runs[i]!;
    const second = runs[i + 1]!;
    const gap = second.min - first.max;
    // After the two, unless something is in the way there.
    const after = second.max + gap;
    if (!runs[i + 2] || runs[i + 2]!.min >= after + size) {
      add(after, [
        [first, second],
        [second, 'moving']
      ]);
    }
    const before = first.min - gap - size;
    if (!runs[i - 1] || runs[i - 1]!.max <= before) {
      add(before, [
        ['moving', first],
        [first, second]
      ]);
    }
    if (gap > size) {
      add(first.max + (gap - size) / 2, [
        [first, 'moving'],
        ['moving', second]
      ]);
    }
  }
  return matches;
}

/** The nearest match within reach, and all that agree with it. */
function nearest(matches: readonly Match[], threshold: number) {
  let best: Match | null = null;
  for (const match of matches) {
    const distance = Math.abs(match.by);
    if (distance > threshold) continue;
    const closer = best ? Math.abs(best.by) - distance : Infinity;
    if (closer > SAME || (closer > -SAME && match.rank < best!.rank)) best = match;
  }
  if (!best) return null;
  const { by } = best;
  return { by, matches: matches.filter((match) => Math.abs(match.by - by) < SAME) };
}

function lineMatches(edges: readonly number[], lines: readonly Line[]): Match[] {
  return edges.flatMap((edge) =>
    lines.map((line) => ({ by: line.at - edge, rank: line.rank, line }))
  );
}

/** The guides for what matched, drawn for the box where it now is. */
function guidesFor(box: Box, axis: Axis, matches: readonly Match[]): Guide[] {
  const cross = CROSS[axis];
  const low = box[cross];
  const high = low + box[SIZE[cross]];
  const lines = new Map<number, Guide>();
  const gaps = new Map<string, Guide>();
  for (const match of matches) {
    if ('line' in match) {
      const { at, from, to } = match.line;
      // One guide for each place, as long as all that shares it.
      const key = Math.round(at / SAME);
      const known = lines.get(key);
      lines.set(key, {
        kind: 'line',
        axis,
        at,
        from: Math.min(from, low, known?.from ?? Infinity),
        to: Math.max(to, high, known?.to ?? -Infinity)
      });
      continue;
    }
    const moving = { min: box[axis], max: box[axis] + box[SIZE[axis]], low, high };
    for (const [first, second] of match.gaps) {
      const a = first === 'moving' ? moving : first;
      const b = second === 'moving' ? moving : second;
      gaps.set(`${a.max} ${b.min}`, {
        kind: 'gap',
        axis,
        from: a.max,
        to: b.min,
        // In the middle of where both are beside the moving box.
        at: (Math.max(a.low, b.low, low) + Math.min(a.high, b.high, high)) / 2
      });
    }
  }
  return [...lines.values(), ...gaps.values()];
}

/** How far to push a box that is being moved, on the axes that may change. */
export function snapMove(
  box: Box,
  targets: SnapTargets,
  threshold: number,
  axes: Record<Axis, boolean> = { x: true, y: true }
): { dx: number; dy: number; guides: Guide[] } {
  const matches = (axis: Axis, from: Box) => {
    const at = from[axis];
    const size = from[SIZE[axis]];
    const lines = lineMatches([at, at + size / 2, at + size], targets.lines[axis]);
    return [...lines, ...gapMatches(from, targets, axis)];
  };
  const find = (axis: Axis, from: Box) =>
    axes[axis] ? (nearest(matches(axis, from), threshold)?.by ?? null) : null;
  const shifted = (dx: number | null, dy: number | null) => ({
    ...box,
    x: box.x + (dx ?? 0),
    y: box.y + (dy ?? 0)
  });

  // What is beside the box, and so which gaps there are, depends on where it is on the other axis.
  const first = find('x', box);
  let dy = find('y', shifted(first, null));
  const dx = find('x', shifted(null, dy));
  if (dx !== first) dy = find('y', shifted(dx, null));

  const moved = shifted(dx, dy);
  // Only what holds where the box ends up.
  const guides = (axis: Axis, by: number | null) =>
    by === null
      ? []
      : guidesFor(
          moved,
          axis,
          matches(axis, moved).filter((match) => Math.abs(match.by) < SAME)
        );
  return { dx: dx ?? 0, dy: dy ?? 0, guides: [...guides('x', dx), ...guides('y', dy)] };
}

/** The box of the resize handles: its top left corner, and its rotation in radians. */
export type HandleFrame = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};

export type ResizeDrag = {
  /** The handle being dragged, such as `top-left`. */
  anchor: string;
  /** Resizing from the centre. */
  centred: boolean;
  /** A corner that keeps the ratio. */
  even: boolean;
};

/**
 * Pulls the dragged edges of a resize onto lines. A frame that is turned by something else than a
 * quarter has no upright edges, so it stays as it is.
 */
export function snapResize(
  frame: HandleFrame,
  { anchor, centred, even }: ResizeDrag,
  targets: SnapTargets,
  threshold: number
): { frame: HandleFrame; guides: Guide[] } {
  const none = { frame, guides: [] };
  if (Math.abs(Math.sin(2 * frame.rotation)) > 1e-6) return none;
  const cos = Math.round(Math.cos(frame.rotation));
  const sin = Math.round(Math.sin(frame.rotation));
  // Which side of the frame is dragged, -1 or 1, and 0 for neither.
  const sx = anchor.includes('left') ? -1 : anchor.includes('right') ? 1 : 0;
  const sy = anchor.includes('top') ? -1 : anchor.includes('bottom') ? 1 : 0;
  const lx = sx > 0 ? frame.width : 0;
  const ly = sy > 0 ? frame.height : 0;
  const corner = { x: frame.x + lx * cos - ly * sin, y: frame.y + lx * sin + ly * cos };

  // Each dragged side of the frame is an upright edge of the design, on one of its axes.
  const side = (s: number, axis: Axis, towards: number) => {
    if (s === 0) return null;
    const found = nearest(lineMatches([corner[axis]], targets.lines[axis]), threshold);
    // How far the side goes in the frame's own direction.
    return found && { ...found, axis, delta: found.by * towards };
  };
  let across = side(sx, cos ? 'x' : 'y', cos || sin);
  let down = side(sy, cos ? 'y' : 'x', cos || -sin);
  if (!across && !down) return none;

  const times = centred ? 2 : 1;
  let dw = across ? sx * across.delta * times : 0;
  let dh = down ? sy * down.delta * times : 0;
  if (even) {
    // Only one side can lead: the nearer one.
    if (across && down) {
      if (Math.abs(across.by) <= Math.abs(down.by)) down = null;
      else across = null;
    }
    const grown = across ? dw / frame.width : dh / frame.height;
    dw = frame.width * grown;
    dh = frame.height * grown;
  }
  const width = frame.width + dw;
  const height = frame.height + dh;
  if (width <= 0 || height <= 0) return none;

  // The corner at the start moves when its side is dragged, and by half from the centre.
  const shift = (s: number, grown: number) => (centred ? -grown / 2 : s < 0 ? -grown : 0);
  const mx = shift(sx, dw);
  const my = shift(sy, dh);
  const next = {
    x: frame.x + mx * cos - my * sin,
    y: frame.y + mx * sin + my * cos,
    width,
    height,
    rotation: frame.rotation
  };

  const xs = [0, width * cos, -height * sin, width * cos - height * sin].map((d) => next.x + d);
  const ys = [0, width * sin, height * cos, width * sin + height * cos].map((d) => next.y + d);
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: 0, h: 0 };
  box.w = Math.max(...xs) - box.x;
  box.h = Math.max(...ys) - box.y;
  const guides = [across, down].flatMap((found) =>
    found ? guidesFor(box, found.axis, found.matches) : []
  );
  return { frame: next, guides };
}
