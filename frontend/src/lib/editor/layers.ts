// What the layers panel does with the order and the selection. Its rows go from the front to the back,
// the other way round than the items of a design.

import { unitsOf } from '#lib/doc/groups.ts';
import { reorderItems } from '#lib/doc/ops.ts';
import type { DesignDoc, Item } from '#lib/doc/types.ts';
import type { PickKeys } from '#lib/ui/sortable.ts';

/** A row of the panel: an item, or the head of a group, which has its members below it when open. */
export type LayerRow =
  | { kind: 'item'; key: string; item: Item; member: boolean }
  /** The members from the front to the back. */
  | { kind: 'group'; key: string; members: Item[]; open: boolean };

export function layerRows(doc: DesignDoc, open: ReadonlySet<string>): LayerRow[] {
  return unitsOf(doc.items)
    .reverse()
    .flatMap((unit): LayerRow[] => {
      const members = unit.toReversed();
      const groupId = members[0]!.groupId;
      const rows = members.map((item): LayerRow => ({
        kind: 'item',
        key: item.id,
        item,
        member: groupId !== null
      }));
      if (groupId === null) return rows;
      const isOpen = open.has(groupId);
      const head: LayerRow = { kind: 'group', key: groupId, members, open: isOpen };
      return isOpen ? [head, ...rows] : [head];
    });
}

/** The items that a row stands for. */
export const idsOfRow = (row: LayerRow) =>
  row.kind === 'item' ? [row.item.id] : row.members.map((item) => item.id);

/** Moves the rows `keys`. `index` is the place among the rows that do not move, 0 at the top. */
export function moveLayers(
  doc: DesignDoc,
  rows: readonly LayerRow[],
  keys: readonly string[],
  index: number
): DesignDoc {
  const lifted = new Set(keys);
  const moving = new Set(rows.filter((row) => lifted.has(row.key)).flatMap(idsOfRow));
  // The row that stays right below, skipping the members of a group that is moved by its head.
  const below = rows
    .filter((row) => !lifted.has(row.key))
    .slice(index)
    .find((row) => idsOfRow(row).some((id) => !moving.has(id)));
  // It is the front one of what is there, so all from it down stays below.
  const front = below ? Math.max(...idsOfRow(below).map((id) => indexIn(doc, id))) : -1;
  const place = doc.items.slice(0, front + 1).filter((item) => !moving.has(item.id)).length;
  return reorderItems(doc, [...moving], place);
}

const indexIn = (doc: DesignDoc, id: string) => doc.items.findIndex((item) => item.id === id);

export type Picked = {
  /** What was picked last comes last. */
  selection: readonly string[];
  /** The row that a range starts from. */
  anchor: string;
};

/** The selection after a click on the row `id`. `idsOf` gives the items of a row. */
export function pickLayer(
  rows: readonly string[],
  { selection, anchor }: { selection: readonly string[]; anchor: string | null },
  id: string,
  { range, toggle }: PickKeys,
  idsOf: (row: string) => readonly string[] = (row) => [row]
): Picked {
  const isPicked = (row: string) => idsOf(row).every((item) => selection.includes(item));
  if (range) {
    // The canvas can have selected something else since the last click here.
    const last = selection.at(-1);
    const from =
      anchor !== null && rows.includes(anchor) && isPicked(anchor)
        ? anchor
        : (rows.find((row) => last !== undefined && idsOf(row).includes(last)) ?? id);
    const [start, end] = [rows.indexOf(from), rows.indexOf(id)];
    const between = rows.slice(Math.min(start, end), Math.max(start, end) + 1);
    if (end < start) between.reverse();
    const picked = new Set(between.flatMap(idsOf));
    const kept = toggle ? selection.filter((other) => !picked.has(other)) : [];
    return { selection: [...kept, ...picked], anchor: from };
  }
  const own = idsOf(id);
  if (!toggle) return { selection: [...own], anchor: id };
  const others = selection.filter((other) => !own.includes(other));
  return { selection: isPicked(id) ? others : [...others, ...own], anchor: id };
}
