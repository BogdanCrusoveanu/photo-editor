// Lining up and spacing out the selected items. Each takes their bounding boxes, one for a whole
// group, leaves hidden ones out, and moves only those that their lock allows.

import { rotatedBounds, uniteBoxes, type Box } from './geometry.ts';
import { unitsOf } from './groups.ts';
import { canTransform, updateItems } from './ops.ts';
import type { DesignDoc, Item } from './types.ts';

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** The axis, and where on it: the start, the middle or the end. */
const ALIGNMENTS = {
  left: ['x', 0],
  center: ['x', 0.5],
  right: ['x', 1],
  top: ['y', 0],
  middle: ['y', 0.5],
  bottom: ['y', 1]
} as const;

const SIZE = { x: 'w', y: 'h' } as const;

/** What is lined up as one: a group of which all members are selected, or a single item. */
function boxesOf(doc: DesignDoc, ids: readonly string[]) {
  const selected = new Set(ids);
  return unitsOf(doc.items)
    .flatMap((unit) => {
      if (unit.every((item) => selected.has(item.id))) return [unit];
      return unit.filter((item) => selected.has(item.id)).map((item) => [item]);
    })
    .flatMap((items) => {
      const shown = items.filter((item) => item.visible);
      return shown.length > 0 ? [{ items, box: uniteBoxes(shown.map(rotatedBounds))! }] : [];
    });
}

/** The items that alignment moves as one, for each thing that it sees among these. */
export const alignUnits = (doc: DesignDoc, ids: readonly string[]) =>
  boxesOf(doc, ids).map(({ items }) => items);

function shift(doc: DesignDoc, axis: 'x' | 'y', by: ReadonlyMap<string, number>) {
  return updateItems(doc, [...by.keys()], (item: Item) => ({
    [axis]: item[axis] + by.get(item.id)!
  }));
}

/** One item goes to that place of the design, several to that place of the box around them. */
export function alignItems(doc: DesignDoc, ids: readonly string[], to: Alignment): DesignDoc {
  const [axis, share] = ALIGNMENTS[to];
  const boxes = boxesOf(doc, ids);
  if (boxes.length === 0) return doc;
  const design: Box = { x: 0, y: 0, w: doc.width, h: doc.height };
  const around = boxes.length === 1 ? design : uniteBoxes(boxes.map(({ box }) => box))!;
  const at = (box: Box) => box[axis] + share * box[SIZE[axis]];
  const by = boxes.flatMap(({ items, box }) =>
    items.map((item) => [item.id, at(around) - at(box)] as const)
  );
  return shift(doc, axis, new Map(by));
}

/**
 * Makes the gaps between three or more items the same, along one axis. The first and the last stay,
 * and so do locked ones, with the others spread evenly between those that stay.
 */
export function distributeItems(doc: DesignDoc, ids: readonly string[], axis: 'x' | 'y') {
  const size = SIZE[axis];
  const boxes = boxesOf(doc, ids);
  if (boxes.length < 3) return doc;
  const centre = (box: Box) => box[axis] + box[size] / 2;
  boxes.sort((a, b) => centre(a.box) - centre(b.box));

  const by = new Map<string, number>();
  let from = 0;
  for (let i = 1; i < boxes.length; i++) {
    if (i < boxes.length - 1 && boxes[i]!.items.some(canTransform)) continue;
    const start = boxes[from]!.box;
    const between = boxes.slice(from + 1, i);
    const filled = between.reduce((sum, { box }) => sum + box[size], 0);
    const gap = (boxes[i]!.box[axis] - start[axis] - start[size] - filled) / (between.length + 1);
    let at = start[axis] + start[size] + gap;
    for (const { items, box } of between) {
      for (const item of items) by.set(item.id, at - box[axis]);
      at += box[size] + gap;
    }
    from = i;
  }
  return shift(doc, axis, by);
}
