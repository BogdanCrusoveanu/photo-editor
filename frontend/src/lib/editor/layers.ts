// What the layers panel does with the order and the selection. Its rows go from the front to the back,
// the other way round than the items of a design.

import { reorderItems } from '#lib/doc/ops.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import type { PickKeys } from '#lib/ui/sortable.ts';

/** `index` is the place among the rows that do not move, 0 at the top. */
export function moveLayers(doc: DesignDoc, ids: readonly string[], index: number): DesignDoc {
  const moving = new Set(ids);
  const rest = doc.items.filter((item) => !moving.has(item.id)).length;
  return reorderItems(doc, ids, rest - index);
}

export type Picked = {
  /** What was picked last comes last. */
  selection: readonly string[];
  /** The row that a range starts from. */
  anchor: string;
};

/** The selection after a click on the row `id`. */
export function pickLayer(
  rows: readonly string[],
  { selection, anchor }: { selection: readonly string[]; anchor: string | null },
  id: string,
  { range, toggle }: PickKeys
): Picked {
  if (range) {
    // The canvas can have selected something else since the last click here.
    const from = anchor !== null && selection.includes(anchor) ? anchor : (selection.at(-1) ?? id);
    const [start, end] = [rows.indexOf(from), rows.indexOf(id)];
    const between = rows.slice(Math.min(start, end), Math.max(start, end) + 1);
    if (end < start) between.reverse();
    const kept = toggle ? selection.filter((other) => !between.includes(other)) : [];
    return { selection: [...kept, ...between], anchor: from };
  }
  if (!toggle) return { selection: [id], anchor: id };
  const others = selection.filter((other) => other !== id);
  return {
    selection: others.length < selection.length ? others : [...selection, id],
    anchor: id
  };
}
