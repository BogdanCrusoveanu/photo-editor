// The edits that add shape items and turn them into photo frames.

import { createPhoto, createShape } from './create.ts';
import type { Box, Point } from './geometry.ts';
import { canEdit, round } from './ops.ts';
import type { ShapeChoice } from './presets.ts';
import { naturalRatio } from './shapes.ts';
import type { DesignDoc, ShapeItem } from './types.ts';

/** The longer side of a shape that is not drawn, as a share of the shorter side of the design. */
const SHARE = 0.4;
/** The height of a rectangle or an oval that is not drawn, per width. A square has its own button. */
const FLAT = 2 / 3;
const MIN_SIDE = 4;

/** Width per height of a regular one: all sides of a polygon are then equally long. */
const regular = ({ shape, oneSide }: ShapeChoice) => (oneSide ? 1 : naturalRatio(shape));

/** The box of a shape that is added with a click, around its centre. */
export function defaultBox(doc: DesignDoc, choice: ShapeChoice, { x, y }: Point): Box {
  const side = SHARE * Math.min(doc.width, doc.height);
  const flat = !choice.oneSide && (choice.shape.kind === 'rect' || choice.shape.kind === 'ellipse');
  const ratio = flat ? 1 / FLAT : regular(choice);
  const w = ratio >= 1 ? side : side * ratio;
  return { x: round(x), y: round(y), w: round(w), h: round(w / ratio) };
}

/**
 * The box of a shape that is drawn from one corner to another, around its centre. A square and a
 * circle are always regular, and the others when `keep` is on.
 */
export function drawnBox(from: Point, to: Point, choice: ShapeChoice, keep: boolean): Box {
  let w = Math.abs(to.x - from.x);
  let h = Math.abs(to.y - from.y);
  if (keep || choice.oneSide) {
    const ratio = regular(choice);
    // As large as the longer way of the pointer asks for, and no side shorter than an item's.
    w = Math.max(w, h * ratio, MIN_SIDE * Math.max(1, ratio));
    h = w / ratio;
  } else {
    w = Math.max(MIN_SIDE, w);
    h = Math.max(MIN_SIDE, h);
  }
  w = round(w);
  h = round(h);
  return {
    x: round(from.x + (to.x < from.x ? -w : w) / 2),
    y: round(from.y + (to.y < from.y ? -h : h) / 2),
    w,
    h
  };
}

export const shapeItem = ({ label, shape }: ShapeChoice, box: Box): ShapeItem =>
  createShape({ name: label, shape, ...box });

/** Puts an empty photo frame where a shape was, with its place, outline and stroke. */
export function useAsFrame(doc: DesignDoc, id: string): DesignDoc {
  const index = doc.items.findIndex((item) => item.id === id);
  const item = doc.items[index];
  if (item?.kind !== 'shape' || !canEdit(item)) return doc;
  const kept: Partial<ShapeItem> = { ...item };
  // A frame has neither: it is a photo, and its photo fills it.
  delete kept.kind;
  delete kept.fill;
  return {
    ...doc,
    items: doc.items.with(index, createPhoto(kept as Omit<ShapeItem, 'kind' | 'fill'>))
  };
}
