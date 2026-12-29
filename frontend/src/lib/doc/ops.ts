// Every edit of a design. Each returns a new document that reuses the items it did not touch, or
// the same document when nothing changed. Locks are checked here, see `document-model.md § Lock rules`.

import { normalizeAngle } from './geometry.ts';
import { dissolveSingles, unitsOf } from './groups.ts';
import { cutName } from './names.ts';
import type { DesignDoc, Item, Lock, PhotoItem, ShapeItem, TextItem } from './types.ts';

export const canSelectOnCanvas = (item: Item) => item.lock !== 'all';
/** Move, resize, rotate, align, nudge. */
export const canTransform = (item: Item) => item.lock === 'none';
/** Photo, fit, colour, text, opacity and the rest of the look. */
export const canEdit = (item: Item) => item.lock !== 'all';
/** Delete and cut. */
export const canDelete = (item: Item) => item.lock === 'none';

// `lock`, `visible` and `name` have their own edits, which every lock allows.
type Fixed = 'id' | 'kind' | 'lock' | 'visible' | 'name';
/** New values for items. A key that an item's kind does not have is ignored for that item. */
export type ItemPatch = Partial<Omit<PhotoItem, Fixed>> &
  Partial<Omit<ShapeItem, Fixed>> &
  Partial<Omit<TextItem, Fixed>>;

/** The items with these ids, from the back to the front. */
export function itemsOf(doc: DesignDoc, ids: readonly string[]): Item[] {
  const wanted = new Set(ids);
  return doc.items.filter((item) => wanted.has(item.id));
}

const FIXED = new Set(['id', 'kind', 'lock', 'visible', 'name']);
const TRANSFORM = new Set(['x', 'y', 'w', 'h', 'rotation']);

export function addItems(doc: DesignDoc, items: readonly Item[], index = doc.items.length) {
  if (items.length === 0 || Number.isNaN(index)) return doc;
  return { ...doc, items: doc.items.toSpliced(Math.max(0, index), 0, ...items) };
}

export function removeItems(doc: DesignDoc, ids: readonly string[]): DesignDoc {
  const wanted = new Set(ids);
  const items = doc.items.filter((item) => !(wanted.has(item.id) && canDelete(item)));
  return items.length === doc.items.length ? doc : { ...doc, items: dissolveSingles(items) };
}

/**
 * Adds a copy of every item of `ids`, right above the topmost of them and its group. A copy is not
 * locked and not in a collage cell, and the copies of one group form a group of their own, unless
 * there is only one. `place` says what differs.
 */
export function duplicateItems(
  doc: DesignDoc,
  ids: readonly string[],
  place: Place
): { doc: DesignDoc; ids: string[] } {
  const wanted = new Set(ids);
  const originals = doc.items.filter((item) => wanted.has(item.id));
  if (originals.length === 0) return { doc, ids: [] };
  const copies = copiesOf(originals, place);
  // The members of a group stay next to each other.
  const top = originals.at(-1)!;
  const above =
    top.groupId === null
      ? doc.items.indexOf(top) + 1
      : doc.items.findLastIndex((item) => item.groupId === top.groupId) + 1;
  return { doc: addItems(doc, copies, above), ids: copies.map((copy) => copy.id) };
}

/** Adds copies of items, which need not be of this design, on top of everything. */
export function pasteItems(
  doc: DesignDoc,
  items: readonly Item[],
  place: Place
): { doc: DesignDoc; ids: string[] } {
  const copies = copiesOf(items, place);
  return { doc: addItems(doc, copies), ids: copies.map((copy) => copy.id) };
}

type Place = (item: Item) => Partial<Pick<Item, 'x' | 'y'>>;

function copiesOf(originals: readonly Item[], place: Place): Item[] {
  const groups = new Map<string, string | null>();
  return originals.map((item): Item => {
    let { groupId } = item;
    if (groupId !== null) {
      if (!groups.has(groupId)) {
        const several = originals.filter((other) => other.groupId === groupId).length > 1;
        groups.set(groupId, several ? crypto.randomUUID() : null);
      }
      groupId = groups.get(groupId)!;
    }
    const { x = item.x, y = item.y } = place(item);
    const copy = { ...item, id: crypto.randomUUID(), groupId, x: round(x), y: round(y) };
    copy.lock = 'none';
    if (copy.kind === 'photo') copy.cell = null;
    return copy;
  });
}

/** Changes content, look or geometry. Each item takes the part of the patch that its lock allows. */
export function updateItems(
  doc: DesignDoc,
  ids: readonly string[],
  patch: ItemPatch | ((item: Item) => ItemPatch)
): DesignDoc {
  return mapItems(doc, ids, (item) => {
    const changes = typeof patch === 'function' ? patch(item) : patch;
    const allowed: [string, unknown][] = [];
    for (const [key, value] of Object.entries(changes)) {
      if (FIXED.has(key) || !Object.hasOwn(item, key)) continue;
      if (!(TRANSFORM.has(key) ? canTransform(item) : canEdit(item))) continue;
      const fitted = fitValue(key, value);
      if (fitted !== undefined) allowed.push([key, fitted]);
    }
    const next = withValues(item, Object.fromEntries(allowed));
    // A cell that is moved, sized or turned by hand leaves the collage.
    const left =
      next !== item &&
      next.kind === 'photo' &&
      next.cell !== null &&
      allowed.some(
        ([key, value]) => TRANSFORM.has(key) && (item as unknown as ItemPatch)[key as 'x'] !== value
      );
    return left ? { ...next, cell: null } : next;
  });
}

export function moveItems(doc: DesignDoc, ids: readonly string[], dx: number, dy: number) {
  return updateItems(doc, ids, (item) => ({ x: item.x + dx, y: item.y + dy }));
}

/** A new size, and a new centre when a side or corner stays in place. */
export function resizeItem(
  doc: DesignDoc,
  id: string,
  frame: { w: number; h: number; x?: number; y?: number }
) {
  return updateItems(doc, [id], frame);
}

type Direction = 'front' | 'back' | 'forward' | 'backward';

/**
 * Changes the stacking order. A number is the place among the items that do not move, 0 at the back.
 * The moved items keep their order. A whole group moves past the others as one, and they past it.
 * Some members of a group move only within it.
 */
export function reorderItems(
  doc: DesignDoc,
  ids: readonly string[],
  to: Direction | number
): DesignDoc {
  if (Number.isNaN(to)) return doc;
  const wanted = new Set(ids);
  const isWanted = (item: Item) => wanted.has(item.id);

  // First within the groups that move only in part.
  let below = 0;
  const units = unitsOf(doc.items).map((unit) => {
    const start = below;
    below += unit.filter((item) => !isWanted(item)).length;
    if (unit.every(isWanted) || !unit.some(isWanted)) return unit;
    return moved(unit, isWanted, typeof to === 'number' ? to - start : to);
  });

  // Then the whole ones among each other.
  const isWhole = (unit: Item[]) => unit.every(isWanted);
  const place = typeof to === 'number' ? unitPlace(units, isWhole, isWanted, to) : to;
  const items = moved(units, isWhole, place).flat();

  return items.every((item, i) => item === doc.items[i]) ? doc : { ...doc, items };
}

/** The list with some entries at another place. A number counts the entries that stay. */
function moved<T>(list: T[], isMoving: (entry: T) => boolean, to: Direction | number): T[] {
  if (to === 'forward' || to === 'backward') {
    const result = [...list];
    // Walk from the side they move to, so that neighbours do not pass each other.
    const step = to === 'forward' ? 1 : -1;
    for (let n = 0; n < result.length; n++) {
      const i = to === 'forward' ? result.length - 1 - n : n;
      const entry = result[i]!;
      const next = result[i + step];
      if (isMoving(entry) && next !== undefined && !isMoving(next)) {
        result[i] = next;
        result[i + step] = entry;
      }
    }
    return result;
  }
  const rest = list.filter((entry) => !isMoving(entry));
  const index = to === 'front' ? rest.length : to === 'back' ? 0 : to;
  return rest.toSpliced(Math.max(0, index), 0, ...list.filter(isMoving));
}

/**
 * How many of the units that stay are below a place that is counted in items. A place inside a group
 * goes to the far side of it, seen from where the items come from.
 */
function unitPlace(
  units: Item[][],
  isMoving: (unit: Item[]) => boolean,
  isWanted: (item: Item) => boolean,
  to: number
) {
  const staying = units.filter((unit) => !isMoving(unit));
  let items = 0;
  let index = 0;
  for (const unit of staying) {
    const size = unit.filter((item) => !isWanted(item)).length;
    if (items + size > to) break;
    items += size;
    index++;
  }
  if (items >= to || index === staying.length) return index;
  const from = units.findIndex(isMoving);
  return from > units.indexOf(staying[index]!) ? index : index + 1;
}

/** Every item can be locked and unlocked, whatever its lock is now. */
export function setLock(doc: DesignDoc, ids: readonly string[], lock: Lock) {
  return mapItems(doc, ids, (item) => withValues(item, { lock }));
}

/** Whether there are such items and none of them is free, so that `toggleLock` unlocks them. */
export function areLocked(doc: DesignDoc, ids: readonly string[]) {
  const items = itemsOf(doc, ids);
  return items.length > 0 && items.every((item) => item.lock !== 'none');
}

/** Locks the free ones in place, and leaves how the others are locked. Unlocks all if none is free. */
export function toggleLock(doc: DesignDoc, ids: readonly string[]) {
  if (areLocked(doc, ids)) return setLock(doc, ids, 'none');
  return mapItems(doc, ids, (item) =>
    item.lock === 'none' ? withValues(item, { lock: 'position' }) : item
  );
}

export function setVisible(doc: DesignDoc, ids: readonly string[], visible: boolean) {
  return mapItems(doc, ids, (item) => withValues(item, { visible }));
}

/** An empty name is ignored, and a long one is cut. */
export function renameItem(doc: DesignDoc, id: string, name: string) {
  const kept = cutName(name.trim());
  return kept ? mapItems(doc, [id], (item) => withValues(item, { name: kept })) : doc;
}

function mapItems(doc: DesignDoc, ids: readonly string[], change: (item: Item) => Item) {
  const wanted = new Set(ids);
  let changed = false;
  const items = doc.items.map((item) => {
    if (!wanted.has(item.id)) return item;
    const next = change(item);
    changed ||= next !== item;
    return next;
  });
  return changed ? { ...doc, items } : doc;
}

/** The same item when every value is already there. */
function withValues(item: Item, values: Partial<Item>): Item {
  const current = item as unknown as Record<string, unknown>;
  const differs = Object.entries(values).some(([key, value]) => !same(current[key], value));
  return differs ? ({ ...item, ...values } as Item) : item;
}

/** Positions, sizes and angles are kept to 0.01. */
export const round = (value: number) => Math.round(value * 100) / 100;

/** Keeps single numbers inside their limits. Undefined means: leave the old value. */
function fitValue(key: string, value: unknown): unknown {
  if (typeof value !== 'number') return value;
  if (!Number.isFinite(value)) return undefined;
  if (key === 'x' || key === 'y') return round(value);
  if (key === 'w' || key === 'h') return Math.max(4, round(value));
  if (key === 'rotation') return normalizeAngle(round(value));
  if (key === 'opacity') return clamp(value, 0, 1);
  if (key === 'size') return clamp(value, 4, 2000);
  if (key === 'weight') return clamp(value, 100, 900);
  if (key === 'lineHeight' && value <= 0) return undefined;
  return value;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Equality of plain JSON values. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    )
  );
}
