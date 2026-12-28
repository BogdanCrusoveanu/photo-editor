// Every shape, drawn into the box from (0, 0) to (w, h) and touching all four sides of it.

import type { Box, Point } from './geometry.ts';
import type { ShapeSpec } from './types.ts';

/** The part of a canvas context that a shape needs. */
export interface PathContext {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number
  ): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  closePath(): void;
}

// The heart in a unit box: its start, then curves of two control points and an end.
const HEART_START: Point = { x: 0.5, y: 0.25 };
const HEART_LEFT = [
  [0.5, 0.1, 0.35, 0, 0.25, 0],
  [0.1, 0, 0, 0.12, 0, 0.3],
  [0, 0.6, 0.35, 0.8, 0.5, 1]
] as const;
const HEART_CURVES: readonly (readonly [number, number, number, number, number, number])[] = [
  ...HEART_LEFT,
  // The mirror image, back to the start.
  [0.65, 0.8, 1, 0.6, 1, 0.3],
  [1, 0.12, 0.9, 0, 0.75, 0],
  [0.65, 0, 0.5, 0.1, 0.5, 0.25]
];
const CURVE_STEPS = 64;

/** Draws the outline. The caller begins the path. */
export function tracePath(ctx: PathContext, shape: ShapeSpec, w: number, h: number): void {
  switch (shape.kind) {
    case 'rect': {
      const r = cornerRadius(shape.radius, w, h);
      if (r === 0) {
        tracePoints(ctx, [
          { x: 0, y: 0 },
          { x: w, y: 0 },
          { x: w, y: h },
          { x: 0, y: h }
        ]);
        return;
      }
      ctx.moveTo(r, 0);
      ctx.arcTo(w, 0, w, h, r);
      ctx.arcTo(w, h, 0, h, r);
      ctx.arcTo(0, h, 0, 0, r);
      ctx.arcTo(0, 0, w, 0, r);
      ctx.closePath();
      return;
    }
    case 'ellipse':
      ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.closePath();
      return;
    case 'polygon':
    case 'star':
      tracePoints(ctx, cornersOf(shape, w, h));
      return;
    case 'heart':
      ctx.moveTo(HEART_START.x * w, HEART_START.y * h);
      for (const [c1x, c1y, c2x, c2y, x, y] of HEART_CURVES) {
        ctx.bezierCurveTo(c1x * w, c1y * h, c2x * w, c2y * h, x * w, y * h);
      }
      ctx.closePath();
  }
}

/** Whether (px, py) is inside the shape of size w × h, without a canvas. */
export function pointInShape(
  shape: ShapeSpec,
  w: number,
  h: number,
  px: number,
  py: number
): boolean {
  if (px < 0 || py < 0 || px > w || py > h) return false;
  switch (shape.kind) {
    case 'rect': {
      const r = cornerRadius(shape.radius, w, h);
      // How far the point reaches into a corner square, on each axis.
      const dx = Math.max(r - px, px - (w - r), 0);
      const dy = Math.max(r - py, py - (h - r), 0);
      return dx * dx + dy * dy <= r * r;
    }
    case 'ellipse':
      return ((px - w / 2) / (w / 2)) ** 2 + ((py - h / 2) / (h / 2)) ** 2 <= 1;
    case 'polygon':
    case 'star':
      return insidePoints(cornersOf(shape, w, h), px, py);
    case 'heart':
      return insidePoints(heartPoints(w, h), px, py);
  }
}

/** The outline as straight lines, in either direction. Curves are close enough for hit tests. */
export function outlinePoints(shape: ShapeSpec, w: number, h: number): Point[] {
  switch (shape.kind) {
    case 'rect': {
      const r = cornerRadius(shape.radius, w, h);
      const corners = [
        { x: w - r, y: r, from: -90 },
        { x: w - r, y: h - r, from: 0 },
        { x: r, y: h - r, from: 90 },
        { x: r, y: r, from: 180 }
      ];
      const steps = r === 0 ? 0 : CURVE_STEPS / 4;
      return corners.flatMap(({ x, y, from }) =>
        Array.from({ length: steps + 1 }, (_, i) => {
          const angle = ((from + (steps && (i / steps) * 90)) * Math.PI) / 180;
          return { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) };
        })
      );
    }
    case 'ellipse':
      return Array.from({ length: CURVE_STEPS * 2 }, (_, i) => {
        const angle = (i / CURVE_STEPS) * Math.PI;
        return { x: (w / 2) * (1 + Math.cos(angle)), y: (h / 2) * (1 + Math.sin(angle)) };
      });
    case 'polygon':
    case 'star':
      return cornersOf(shape, w, h);
    case 'heart':
      return heartPoints(w, h);
  }
}

/** The box around the traced path. */
export function shapeBounds(shape: ShapeSpec, w: number, h: number): Box {
  if (shape.kind === 'rect' || shape.kind === 'ellipse') return { x: 0, y: 0, w, h };
  const points = shape.kind === 'heart' ? heartPoints(w, h) : cornersOf(shape, w, h);
  return boundsOf(points);
}

function cornerRadius(radius: number, w: number, h: number): number {
  return (radius * Math.min(w, h)) / 2;
}

function tracePoints(ctx: PathContext, points: readonly Point[]): void {
  points.forEach(({ x, y }, i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
}

type Cornered = Extract<ShapeSpec, { kind: 'polygon' | 'star' }>;

/** Width per height of the shape before it is stretched to a box. */
export function naturalRatio(shape: ShapeSpec): number {
  if (shape.kind !== 'polygon' && shape.kind !== 'star') return 1;
  const { w, h } = boundsOf(unitCorners(shape));
  return w / h;
}

/** Corners on a unit circle, starting at the top. */
function unitCorners(shape: Cornered): Point[] {
  const count = shape.kind === 'star' ? shape.points * 2 : shape.sides;
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const radius = shape.kind === 'star' && i % 2 === 1 ? shape.inner : 1;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
}

/** The corners with their bounding box stretched to w × h. */
function cornersOf(shape: Cornered, w: number, h: number): Point[] {
  const unit = unitCorners(shape);
  const box = boundsOf(unit);
  return unit.map((p) => ({ x: ((p.x - box.x) / box.w) * w, y: ((p.y - box.y) / box.h) * h }));
}

/** The heart as straight lines, close enough for hit tests. */
function heartPoints(w: number, h: number): Point[] {
  const points: Point[] = [];
  let from = HEART_START;
  for (const [c1x, c1y, c2x, c2y, x, y] of HEART_CURVES) {
    for (let step = 1; step <= CURVE_STEPS; step++) {
      const t = step / CURVE_STEPS;
      const u = 1 - t;
      const at = (p0: number, p1: number, p2: number, p3: number) =>
        u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
      points.push({ x: at(from.x, c1x, c2x, x) * w, y: at(from.y, c1y, c2y, y) * h });
    }
    from = { x, y };
  }
  return points;
}

function boundsOf(points: readonly Point[]): Box {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Even-odd rule: count the edges to the right of the point. */
function insidePoints(points: readonly Point[], px: number, py: number): boolean {
  let inside = false;
  let a = points[points.length - 1]!;
  for (const b of points) {
    if (a.y > py !== b.y > py && px < a.x + ((py - a.y) / (b.y - a.y)) * (b.x - a.x)) {
      inside = !inside;
    }
    a = b;
  }
  return inside;
}
