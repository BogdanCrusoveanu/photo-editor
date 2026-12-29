// Collage layouts, and the edits that make and change a collage. A cell is a photo item with `cell`
// set. Its frame comes from the layout, the gap and the padding, see `applyCollage`.

import { tidyGroups } from './groups.ts';
import { createPhoto } from './create.ts';
import { canEdit, canTransform, same, updateItems } from './ops.ts';
import type { DesignDoc, Item, PhotoItem } from './types.ts';

/** A place in a layout, in shares of the design from 0 to 1. */
export type Cell = { id: string; x: number; y: number; w: number; h: number };

export type Layout = { id: string; name: string; cells: readonly Cell[] };

type Area = Omit<Cell, 'id'>;

const whole: Area = { x: 0, y: 0, w: 1, h: 1 };

/** Equal parts beside each other, from left to right. */
const across = ({ x, y, w, h }: Area, n: number): Area[] =>
  Array.from({ length: n }, (_, i) => ({ x: x + (w * i) / n, y, w: w / n, h }));

/** Equal parts under each other, from top to bottom. */
const down = ({ x, y, w, h }: Area, n: number): Area[] =>
  Array.from({ length: n }, (_, i) => ({ x, y: y + (h * i) / n, w, h: h / n }));

/** Rows of equal height, with as many cells each as `counts` says. */
const rows = (...counts: number[]) =>
  down(whole, counts.length).flatMap((row, i) => across(row, counts[i]!));

const layout = (id: string, name: string, areas: readonly Area[]): Layout => ({
  id,
  name,
  cells: areas.map((area, i) => ({ id: String(i + 1), ...area }))
});

const [left, right] = across(whole, 2) as [Area, Area];
const [top, bottom] = down(whole, 2) as [Area, Area];

/** No side of a cell is under a quarter of the design, so that every design has room for it. */
export const LAYOUTS: readonly Layout[] = [
  layout('2-columns', 'Side by side', across(whole, 2)),
  layout('2-rows', 'One above the other', down(whole, 2)),
  layout('3-columns', 'Three columns', across(whole, 3)),
  layout('3-left', 'Large on the left', [left, ...down(right, 2)]),
  layout('3-top', 'Large at the top', [top, ...across(bottom, 2)]),
  layout('4-grid', 'Grid', rows(2, 2)),
  layout('4-left', 'Large on the left', [
    { x: 0, y: 0, w: 2 / 3, h: 1 },
    ...down({ x: 2 / 3, y: 0, w: 1 / 3, h: 1 }, 3)
  ]),
  layout('4-top', 'Large at the top', [
    { x: 0, y: 0, w: 1, h: 2 / 3 },
    ...across({ x: 0, y: 2 / 3, w: 1, h: 1 / 3 }, 3)
  ]),
  layout('5-rows', 'Two above three', rows(2, 3)),
  layout('5-left', 'Large on the left', [left, ...down(right, 2).flatMap((row) => across(row, 2))]),
  layout('6-wide', 'Three across, two down', rows(3, 3)),
  layout('6-tall', 'Two across, three down', rows(2, 2, 2)),
  layout('7-rows', 'Two, three, two', rows(2, 3, 2)),
  layout('8-wide', 'Four across, two down', rows(4, 4)),
  layout('8-rows', 'Three, two, three', rows(3, 2, 3)),
  layout('9-grid', 'Grid', rows(3, 3, 3))
];

export const layoutOf = (id: string) => LAYOUTS.find((layout) => layout.id === id);

export type Spacing = { gap: number; padding: number };

/** No cell gets smaller than this. A little over 4, because edges are rounded. */
const LEAST = 4.02;

/**
 * The frames of the cells in design pixels, as `x`, `y` of the centre with `w` and `h`. A gap or
 * padding that would leave a cell no room counts as the largest one that does.
 */
export function cellFrames(
  { width, height }: Pick<DesignDoc, 'width' | 'height'>,
  { cells }: Layout,
  { gap, padding }: Spacing
) {
  const minW = Math.min(...cells.map((cell) => cell.w));
  const minH = Math.min(...cells.map((cell) => cell.h));
  const pad = Math.max(
    0,
    Math.min(padding, (width - LEAST / minW) / 2, (height - LEAST / minH) / 2)
  );
  const innerW = width - 2 * pad;
  const innerH = height - 2 * pad;
  // From `share * (inner + gap) - gap >= LEAST`, for the narrowest and the lowest cell.
  const most = (share: number, inner: number) =>
    share < 1 ? (share * inner - LEAST) / (1 - share) : Infinity;
  const between = Math.max(0, Math.min(gap, most(minW, innerW), most(minH, innerH)));

  // To 0.02, so that both the size and the centre come out in hundredths.
  const edge = (value: number) => Math.round(value * 50) / 50;
  const along = (start: number, share: number, inner: number) => {
    const from = edge(pad + start * (inner + between));
    const to = edge(pad + (start + share) * (inner + between) - between);
    return {
      centre: Math.round((from + to) * 50) / 100,
      size: Math.round((to - from) * 100) / 100
    };
  };
  return cells.map((cell) => {
    const x = along(cell.x, cell.w, innerW);
    const y = along(cell.y, cell.h, innerH);
    return { id: cell.id, x: x.centre, y: y.centre, w: x.size, h: y.size };
  });
}

/**
 * Puts every cell where the layout, the gap and the padding say, also a locked one. Photos keep their
 * zoom and pan.
 */
export function applyCollage(doc: DesignDoc): DesignDoc {
  const { collage } = doc;
  const layout = collage && layoutOf(collage.layoutId);
  if (!collage || !layout) return doc;
  const frames = new Map(cellFrames(doc, layout, collage).map(({ id, ...frame }) => [id, frame]));
  let changed = false;
  const items = doc.items.map((item): Item => {
    const frame = item.kind === 'photo' && item.cell !== null ? frames.get(item.cell) : undefined;
    if (!frame) return item;
    const { x, y, w, h } = item;
    if (same({ x, y, w, h }, frame)) return item;
    changed = true;
    return { ...item, ...frame };
  });
  return changed ? { ...doc, items } : doc;
}

const isCell = (item: Item): item is PhotoItem => item.kind === 'photo' && item.cell !== null;

/** The cells that the design has, in the order of its layout. */
export function cellItems(doc: DesignDoc): PhotoItem[] {
  const layout = doc.collage && layoutOf(doc.collage.layoutId);
  const order = new Map(layout?.cells.map((cell, i) => [cell.id, i]));
  const place = (item: PhotoItem) => order.get(item.cell!) ?? order.size;
  return doc.items.filter(isCell).sort((a, b) => place(a) - place(b));
}

/** The corner radius that all cells have, or `NaN` if they differ. */
export function cellRadius(doc: DesignDoc): number {
  const radii = cellItems(doc).map(({ shape }) => (shape.kind === 'rect' ? shape.radius : NaN));
  const [first = 0] = radii;
  return radii.every((radius) => radius === first) ? first : NaN;
}

export function setCollageRadius(doc: DesignDoc, radius: number): DesignDoc {
  if (!Number.isFinite(radius)) return doc;
  const share = Math.min(1, Math.max(0, radius));
  return updateItems(
    doc,
    cellItems(doc).map((item) => item.id),
    { shape: { kind: 'rect', radius: share } }
  );
}

export function setSpacing(doc: DesignDoc, spacing: Partial<Spacing>): DesignDoc {
  if (!doc.collage || !Object.values(spacing).every(Number.isFinite)) return doc;
  const collage = { ...doc.collage, ...spacing };
  collage.gap = Math.max(0, collage.gap);
  collage.padding = Math.max(0, collage.padding);
  if (same(collage, doc.collage)) return doc;
  return applyCollage({ ...doc, collage });
}

/** What a new collage has between its cells and around them: a little, whatever the design's size. */
const spacingFor = ({ width, height }: DesignDoc): Spacing => {
  const space = Math.round(Math.min(width, height) * 0.02);
  return { gap: space, padding: space };
};

/**
 * Makes the design a collage with this layout, or gives its collage this one. The photos fill the
 * cells: those of cells first, in cell order, then the free ones from the back to the front. A photo
 * that gets no cell stays as a free item, and one that was a cell goes on top of the others. The
 * layout that the collage has already only brings back cells that are gone.
 */
export function chooseLayout(doc: DesignDoc, layoutId: string): DesignDoc {
  const layout = layoutOf(layoutId);
  if (!layout) return doc;

  const cells = cellItems(doc);
  // Filling an empty cell again would undo where the user has put the photos.
  if (doc.collage?.layoutId === layoutId && cells.length === layout.cells.length) return doc;
  // A free photo that the user locked or hid stays as it is.
  const free = doc.items.filter(
    (item): item is PhotoItem =>
      item.kind === 'photo' &&
      item.cell === null &&
      item.content !== null &&
      item.visible &&
      canTransform(item)
  );
  const photos = [...cells.filter((item) => item.content), ...free].slice(0, layout.cells.length);
  const used = new Set(photos.map((item) => item.id));
  // Empty cells make up the number, and keep how they look.
  const empty = cells.filter((item) => !item.content);
  const radius = cellRadius(doc) || 0;

  const filled = layout.cells.map(({ id }, i): PhotoItem => {
    const source = photos[i] ?? empty[i - photos.length];
    const item = source ?? createPhoto({ shape: { kind: 'rect', radius } });
    return {
      ...item,
      cell: id,
      lock: item.lock === 'all' ? 'all' : 'position',
      rotation: 0,
      groupId: null,
      shape: item.cell === null ? { kind: 'rect', radius } : item.shape
    };
  });
  const kept = new Set(filled.map((item) => item.id));

  // Where the backmost photo was, so that what is behind it stays behind the collage.
  const first = doc.items.findIndex((item) => used.has(item.id) || isCell(item));
  const rest: Item[] = [];
  let at = 0;
  const extra: Item[] = [];
  doc.items.forEach((item, i) => {
    if (i === first) at = rest.length;
    if (kept.has(item.id)) return;
    if (!isCell(item)) rest.push(item);
    else if (item.content) {
      extra.push({ ...item, cell: null, lock: item.lock === 'all' ? 'all' : 'none' });
    }
  });

  const collage = { ...(doc.collage ?? spacingFor(doc)), layoutId };
  const items = tidyGroups([...rest.toSpliced(at, 0, ...filled), ...extra]);
  const next = applyCollage({ ...doc, collage, items });
  return same(next, doc) ? doc : next;
}

/** Puts the photo of one cell into another and that one's into the first, with their adjustments. */
export function swapCells(doc: DesignDoc, a: string, b: string): DesignDoc {
  const find = (id: string) => doc.items.find((item) => item.id === id);
  const first = find(a);
  const second = find(b);
  if (!first || !second || first === second || !isCell(first) || !isCell(second)) return doc;
  if (!canEdit(first) || !canEdit(second)) return doc;
  return updateItems(doc, [a, b], (item) => {
    const { content, adjust } = item.id === a ? second : first;
    return { content, adjust };
  });
}
