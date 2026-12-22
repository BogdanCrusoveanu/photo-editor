// Every edit of a design. Each returns a new document that reuses the items it did not touch, or
// the same document when nothing changed. Locks are checked here, see `document-model.md § Lock rules`.

import { normalizeAngle } from './geometry.ts';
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

const FIXED = new Set(['id', 'kind', 'lock', 'visible', 'name']);
const TRANSFORM = new Set(['x', 'y', 'w', 'h', 'rotation']);

export function addItems(doc: DesignDoc, items: readonly Item[], index = doc.items.length) {
  if (items.length === 0 || Number.isNaN(index)) return doc;
  return { ...doc, items: doc.items.toSpliced(Math.max(0, index), 0, ...items) };
}

export function removeItems(doc: DesignDoc, ids: readonly string[]): DesignDoc {
  const wanted = new Set(ids);
  const items = doc.items.filter((item) => !(wanted.has(item.id) && canDelete(item)));
  return items.length === doc.items.length ? doc : { ...doc, items };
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
    return withValues(item, Object.fromEntries(allowed));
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

/**
 * Changes the stacking order. A number is the place among the items that do not move, 0 at the back.
 * The moved items keep their order.
 */
export function reorderItems(
  doc: DesignDoc,
  ids: readonly string[],
  to: 'front' | 'back' | 'forward' | 'backward' | number
): DesignDoc {
  if (Number.isNaN(to)) return doc;
  const wanted = new Set(ids);
  const moving = doc.items.filter((item) => wanted.has(item.id));
  const rest = doc.items.filter((item) => !wanted.has(item.id));

  let items: Item[];
  if (to === 'forward' || to === 'backward') {
    items = [...doc.items];
    // Walk from the side they move to, so that neighbours do not pass each other.
    const step = to === 'forward' ? 1 : -1;
    for (let n = 0; n < items.length; n++) {
      const i = to === 'forward' ? items.length - 1 - n : n;
      const item = items[i]!;
      const next = items[i + step];
      if (wanted.has(item.id) && next && !wanted.has(next.id)) {
        items[i] = next;
        items[i + step] = item;
      }
    }
  } else {
    const index = to === 'front' ? rest.length : to === 'back' ? 0 : to;
    items = rest.toSpliced(Math.max(0, index), 0, ...moving);
  }

  return items.every((item, i) => item === doc.items[i]) ? doc : { ...doc, items };
}

/** Every item can be locked and unlocked, whatever its lock is now. */
export function setLock(doc: DesignDoc, ids: readonly string[], lock: Lock) {
  return mapItems(doc, ids, (item) => withValues(item, { lock }));
}

export function setVisible(doc: DesignDoc, ids: readonly string[], visible: boolean) {
  return mapItems(doc, ids, (item) => withValues(item, { visible }));
}

/** An empty name is ignored. */
export function renameItem(doc: DesignDoc, id: string, name: string) {
  const trimmed = name.trim();
  return trimmed ? mapItems(doc, [id], (item) => withValues(item, { name: trimmed })) : doc;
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

/** Keeps single numbers inside their limits. Undefined means: leave the old value. */
function fitValue(key: string, value: unknown): unknown {
  if (typeof value !== 'number') return value;
  if (!Number.isFinite(value)) return undefined;
  if (key === 'w' || key === 'h') return Math.max(4, value);
  if (key === 'rotation') return normalizeAngle(value);
  if (key === 'opacity') return clamp(value, 0, 1);
  if (key === 'size') return clamp(value, 4, 2000);
  if (key === 'weight') return clamp(value, 100, 900);
  if (key === 'lineHeight' && value <= 0) return undefined;
  return value;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Equality of plain JSON values. */
function same(a: unknown, b: unknown): boolean {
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
