// What the sections of the properties panel show, and the edits that their fields make.

import {
  rotatedBounds,
  toPx,
  uniteBoxes,
  type Box,
  type RotatedBox,
  type Unit
} from '#lib/doc/geometry.ts';
import { canTransform, itemsOf, moveItems, round, updateItems } from '#lib/doc/ops.ts';
import type { DesignDoc, Item } from '#lib/doc/types.ts';
import { parseNumber } from '#lib/ui/number.ts';
import type { Live } from '../store.svelte.ts';

/** The smallest width and height of an item. */
export const MIN_ITEM_SIDE = 4;

/** The items that the fields of size and position are about: those that can change, if any can. */
export function movable(items: readonly Item[]): readonly Item[] {
  const free = items.filter(canTransform);
  return free.length > 0 ? free : items;
}

/** The value that all of them have, or `NaN` if they differ, which a field shows as "Mixed". */
export function shared(values: readonly number[]): number {
  const [first = NaN] = values;
  return values.every((value) => round(value) === round(first)) ? first : NaN;
}

export type Geometry = { x: number; y: number; w: number; h: number; rotation: number };

/** The top left corner of the box before it is turned. */
const unturned = ({ x, y, w, h, rotation }: RotatedBox): Geometry => ({
  x: x - w / 2,
  y: y - h / 2,
  w,
  h,
  rotation
});

/** The box around several items, as they show. */
const around = (items: readonly Item[]): Box => uniteBoxes(items.map(rotatedBounds))!;

/**
 * What the fields of size and position show. For one item `x` and `y` are the top left corner of its
 * unturned box. For several they are that of the box around them all. During a drag on the canvas it
 * is where the drag is.
 */
export function geometryOf(items: readonly Item[], live: Live | null): Geometry {
  const shown = movable(items);
  const dragged = live && live.kind !== 'marquee' && shown.some(canTransform) ? live : null;
  if (shown.length === 1) return unturned(dragged ?? shown[0]!);
  const box = dragged ? unturned(dragged) : around(shown);
  return {
    x: box.x,
    y: box.y,
    w: shared(shown.map((item) => item.w)),
    h: shared(shown.map((item) => item.h)),
    rotation: shared(shown.map((item) => item.rotation))
  };
}

/** Moves one item, or all of them together, so that `x` or `y` of `geometryOf` is `value`. */
export function setPosition(
  doc: DesignDoc,
  ids: readonly string[],
  axis: 'x' | 'y',
  value: number
): DesignDoc {
  if (!Number.isFinite(value)) return doc;
  const items = movable(itemsOf(doc, ids));
  if (items.length === 0) return doc;
  const by = value - geometryOf(items, null)[axis];
  return moveItems(doc, ids, axis === 'x' ? by : 0, axis === 'y' ? by : 0);
}

/**
 * Gives every item this width or height, and keeps its top left corner before turning. With the
 * ratio locked the other side follows, and neither gets shorter than `MIN_ITEM_SIDE`.
 */
export function setSize(
  doc: DesignDoc,
  ids: readonly string[],
  side: 'w' | 'h',
  value: number,
  keepRatio: boolean
): DesignDoc {
  if (!Number.isFinite(value)) return doc;
  const other = side === 'w' ? 'h' : 'w';
  return updateItems(doc, ids, (item) => {
    // The height of a text follows from its lines, and another width only wraps them again.
    if (item.kind === 'text') {
      if (side === 'h') return {};
      const w = Math.max(MIN_ITEM_SIDE, round(value));
      return { w, x: item.x + (w - item.w) / 2 };
    }
    const next = { w: item.w, h: item.h };
    next[side] = Math.max(MIN_ITEM_SIDE, round(value));
    if (keepRatio) {
      next[other] = round((item[other] * next[side]) / item[side]);
      if (next[other] < MIN_ITEM_SIDE) {
        next[other] = MIN_ITEM_SIDE;
        next[side] = round((item[side] * MIN_ITEM_SIDE) / item[other]);
      }
    }
    return { ...next, x: item.x + (next.w - item.w) / 2, y: item.y + (next.h - item.h) / 2 };
  });
}

const SUFFIXES: Record<string, Unit> = {
  px: 'px',
  cm: 'cm',
  mm: 'mm',
  inch: 'inch',
  in: 'inch'
};

/**
 * A typed length in pixels. It is in `unit`, unless it names another one, as `5 cm` does. Sums work
 * as in other number fields.
 */
export function parseLength(text: string, unit: Unit, dpi: number): number | null {
  const suffix = /(px|cm|mm|inch|in)\s*$/i.exec(text);
  const number = parseNumber(suffix ? text.slice(0, suffix.index) : text);
  if (number === null) return null;
  return toPx(number, suffix ? SUFFIXES[suffix[1]!.toLowerCase()]! : unit, dpi);
}
