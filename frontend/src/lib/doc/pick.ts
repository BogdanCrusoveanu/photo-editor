// What a point or a rectangle on the canvas picks, see `document-model.md § Lock rules`.

import { cornerPoints, toItemBox, type Box, type Point } from './geometry.ts';
import { canSelectOnCanvas } from './ops.ts';
import { outlinePoints, pointInShape } from './shapes.ts';
import type { DesignDoc, Item } from './types.ts';

const pickable = (item: Item) => item.visible && canSelectOnCanvas(item);

/** Whether the point is on the item's shape. Text is hit anywhere in its box. */
function covers(item: Item, point: Point) {
  const { x, y } = toItemBox(item, point);
  const shape = item.kind === 'text' ? ({ kind: 'rect', radius: 0 } as const) : item.shape;
  return pointInShape(shape, item.w, item.h, x, y);
}

/** Whether the item shows at a point of the design, if nothing is in front of it. */
export function showsAt({ width, height, shape }: DesignDoc, item: Item, point: Point): boolean {
  return pointInShape(shape, width, height, point.x, point.y) && covers(item, point);
}

/** The items under a point of the design, the front one first. */
export function itemsAt(doc: DesignDoc, point: Point): Item[] {
  // Outside the design shape nothing is drawn, so nothing is there to click.
  const { width, height, shape } = doc;
  if (!pointInShape(shape, width, height, point.x, point.y)) return [];
  return doc.items.filter((item) => pickable(item) && covers(item, point)).reverse();
}

/** The part of an outline that is inside a box, which is given by its corners, clockwise. */
function clip(outline: readonly Point[], box: readonly Point[]): readonly Point[] {
  let points = outline;
  box.forEach((from, side) => {
    const to = box[(side + 1) % box.length]!;
    /** Above zero on the inner side of this line. */
    const depth = (p: Point) => (to.x - from.x) * (p.y - from.y) - (to.y - from.y) * (p.x - from.x);
    const inside: Point[] = [];
    let a = points.at(-1);
    let da = a ? depth(a) : 0;
    for (const b of points) {
      const db = depth(b);
      if (a && da < 0 !== db < 0) {
        const t = da / (da - db);
        inside.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
      if (db >= 0) inside.push(b);
      a = b;
      da = db;
    }
    points = inside;
  });
  return points;
}

/** The area of an outline. Parts that clipping left without any width add nothing. */
function area(outline: readonly Point[]) {
  let sum = 0;
  outline.forEach((b, i) => {
    const a = outline.at(i - 1)!;
    sum += a.x * b.y - b.x * a.y;
  });
  return Math.abs(sum) / 2;
}

/** A rectangle that is only a line or a point still touches things. */
const MARGIN = 0.05;
/** What rounding can make of no area at all. */
const NO_AREA = 1e-3;

/**
 * The items whose box the rectangle touches, turned ones as they are turned. Only the part inside
 * the design shape counts, since nothing else is drawn.
 */
export function itemsTouching(doc: DesignDoc, rect: Box): Item[] {
  const corners = cornerPoints({
    x: rect.x + rect.w / 2,
    y: rect.y + rect.h / 2,
    w: rect.w + 2 * MARGIN,
    h: rect.h + 2 * MARGIN,
    rotation: 0
  });
  const visible = clip(outlinePoints(doc.shape, doc.width, doc.height), corners);
  if (visible.length === 0) return [];
  return doc.items.filter(
    (item) => pickable(item) && area(clip(visible, cornerPoints(item))) > NO_AREA
  );
}
