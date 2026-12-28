import { describe, expect, test } from 'vitest';
import {
  applyCollage,
  cellItems,
  cellRadius,
  chooseLayout,
  LAYOUTS,
  setCollageRadius,
  setSpacing,
  swapCells
} from './collage.ts';
import { createDoc, createPhoto, createShape } from './create.ts';
import { duplicateItems, moveItems, removeItems, setLock, updateItems } from './ops.ts';
import { addPhotos, movePhoto, type NewPhoto } from './photos.ts';
import { itemsAt } from './pick.ts';
import { resizeDoc, setDesignShape } from './resizeDoc.ts';
import { shapeChoice } from './presets.ts';
import { parseDoc } from './schema.ts';
import type { DesignDoc, PhotoItem } from './types.ts';

const content = (assetId: string) => ({
  assetId,
  fit: 'cover' as const,
  zoom: 1,
  panX: 0,
  panY: 0
});
const photo = (assetId: string, options: Partial<PhotoItem> = {}) =>
  createPhoto({ name: assetId, content: content(assetId), x: 500, y: 500, ...options });
const newPhoto = (assetId: string): NewPhoto => ({
  assetId,
  name: assetId,
  width: 800,
  height: 600
});

const square = (options: Parameters<typeof createDoc>[0] = {}) =>
  createDoc({ width: 1000, height: 1000, ...options });

const assetsOf = (doc: DesignDoc) => cellItems(doc).map((item) => item.content?.assetId ?? null);
const spot = { at: { x: 500, y: 500 }, frame: null, fills: false };

/** Left, top, right and bottom. */
const sides = ({ x, y, w, h }: PhotoItem) => [x - w / 2, y - h / 2, x + w / 2, y + h / 2] as const;

test('there are 16 layouts, for 2 to 9 photos', () => {
  expect(LAYOUTS).toHaveLength(16);
  expect(new Set(LAYOUTS.map((layout) => layout.id)).size).toBe(16);
  const counts = new Set(LAYOUTS.map((layout) => layout.cells.length));
  expect([...counts].sort()).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
});

describe.each(LAYOUTS)('layout $id', (layout) => {
  test.each([
    { width: 1000, height: 1000, space: 0 },
    { width: 1000, height: 1000, space: 100 },
    { width: 1080, height: 1917, space: 0 },
    { width: 1080, height: 1917, space: 100 },
    { width: 16, height: 8000, space: 100 },
    { width: 8000, height: 16, space: 100 },
    { width: 16, height: 16, space: 0 }
  ])('cells stay inside and apart: $width × $height, $space', ({ width, height, space }) => {
    const chosen = chooseLayout(createDoc({ width, height }), layout.id);
    const cells = cellItems(setSpacing(chosen, { gap: space, padding: space }));
    expect(cells).toHaveLength(layout.cells.length);
    cells.forEach((cell, i) => {
      expect(cell.w).toBeGreaterThanOrEqual(4);
      expect(cell.h).toBeGreaterThanOrEqual(4);
      const [left, top, right, bottom] = sides(cell);
      expect(Math.min(left, top)).toBeGreaterThanOrEqual(-1e-6);
      expect(right).toBeLessThanOrEqual(width + 1e-6);
      expect(bottom).toBeLessThanOrEqual(height + 1e-6);
      for (const other of cells.slice(i + 1)) {
        const [l, t, r, b] = sides(other);
        const across = Math.min(right, r) - Math.max(left, l);
        const down = Math.min(bottom, b) - Math.max(top, t);
        expect(Math.min(across, down)).toBeLessThanOrEqual(1e-6);
      }
    });
  });
});

test('the gap is the same between cells, and the padding around them', () => {
  const doc = setSpacing(chooseLayout(square(), '4-grid'), { gap: 30, padding: 50 });
  const [a, b, c] = cellItems(doc).map(sides) as unknown as number[][] as [
    number[],
    number[],
    number[]
  ];
  expect(b[0]! - a[2]!).toBeCloseTo(30, 1);
  expect(c[1]! - a[3]!).toBeCloseTo(30, 1);
  expect([a[0], a[1], b[2], c[3]]).toEqual([50, 50, 950, 950]);
});

describe('choosing a layout', () => {
  test('makes one locked frame for each cell', () => {
    const doc = chooseLayout(square(), '6-wide');
    expect(doc.collage).toEqual({ layoutId: '6-wide', gap: 20, padding: 20 });
    expect(cellItems(doc)).toHaveLength(6);
    expect(cellItems(doc).every((item) => item.lock === 'position' && !item.content)).toBe(true);
    expect(parseDoc(doc)).toEqual(doc);
  });

  test('fills the cells from back to front, and leaves the extra photos on top', () => {
    const start = square({ items: [photo('a'), photo('b'), photo('c')] });
    const doc = chooseLayout(start, '2-columns');
    expect(assetsOf(doc)).toEqual(['a', 'b']);
    expect(doc.items.at(-1)).toBe(start.items[2]);
  });

  test('keeps what is behind the photos behind, and what is in front in front', () => {
    const behind = createShape();
    const front = createShape();
    const doc = chooseLayout(square({ items: [behind, photo('a'), front] }), '2-columns');
    expect(doc.items.map((item) => item.kind)).toEqual(['shape', 'photo', 'photo', 'shape']);
    expect(doc.items[0]).toBe(behind);
  });

  test('leaves locked and hidden free photos alone', () => {
    const items = [photo('a', { lock: 'position' }), photo('b', { visible: false })];
    const doc = chooseLayout(square({ items }), '2-columns');
    expect(assetsOf(doc)).toEqual([null, null]);
    expect(doc.items).toEqual(expect.arrayContaining(items));
  });

  test('again changes nothing', () => {
    const doc = chooseLayout(square({ items: [photo('a')] }), '3-left');
    expect(chooseLayout(doc, '3-left')).toBe(doc);
    expect(chooseLayout(doc, 'no such layout')).toBe(doc);
  });

  test('again leaves an empty cell where it is', () => {
    const doc = chooseLayout(square({ items: [photo('a')] }), '2-columns');
    const [first, second] = cellItems(doc) as [PhotoItem, PhotoItem];
    const swapped = swapCells(doc, first.id, second.id);
    expect(chooseLayout(swapped, '2-columns')).toBe(swapped);
  });

  test('again brings back a cell that is gone', () => {
    const doc = chooseLayout(square(), '2-columns');
    const id = cellItems(doc)[0]!.id;
    const fewer = removeItems(setLock(doc, [id], 'none'), [id]);
    expect(cellItems(chooseLayout(fewer, '2-columns'))).toHaveLength(2);
  });

  test('switching keeps the photos in cell order, also through a smaller layout', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => photo(id));
    const four = chooseLayout(square({ items }), '4-grid');
    const swapped = swapCells(four, cellItems(four)[0]!.id, cellItems(four)[3]!.id);
    expect(assetsOf(swapped)).toEqual(['d', 'b', 'c', 'a']);

    const two = chooseLayout(swapped, '2-columns');
    expect(assetsOf(two)).toEqual(['d', 'b']);
    const free = two.items.slice(2) as PhotoItem[];
    expect(free.map((item) => [item.content?.assetId, item.cell, item.lock])).toEqual([
      ['c', null, 'none'],
      ['a', null, 'none']
    ]);
    expect(assetsOf(chooseLayout(two, '4-left'))).toEqual(['d', 'b', 'c', 'a']);
  });

  test('keeps the corners of the cells', () => {
    const rounded = setCollageRadius(chooseLayout(square(), '2-columns'), 0.4);
    expect(cellRadius(chooseLayout(rounded, '3-top'))).toBe(0.4);
  });
});

test('the corners of all cells change, but not of one that is locked altogether', () => {
  const doc = chooseLayout(square(), '2-columns');
  const locked = setLock(doc, [cellItems(doc)[1]!.id], 'all');
  const rounded = setCollageRadius(locked, 0.5);
  expect(cellItems(rounded).map((item) => item.shape)).toEqual([
    { kind: 'rect', radius: 0.5 },
    { kind: 'rect', radius: 0 }
  ]);
  expect(cellRadius(rounded)).toBeNaN();
});

describe('spacing', () => {
  test('keeps the zoom and pan of each photo', () => {
    const chosen = chooseLayout(square({ items: [photo('a')] }), '2-columns');
    const id = cellItems(chosen)[0]!.id;
    const moved = movePhoto(chosen, id, { width: 800, height: 600 }, { scale: 2 });
    const before = cellItems(moved)[0]!;
    const after = cellItems(setSpacing(moved, { gap: 80 }))[0]!;
    expect(after.w).toBeLessThan(before.w);
    expect(after.content).toBe(before.content);
  });

  test('that is the same changes nothing', () => {
    const doc = chooseLayout(square(), '2-columns');
    expect(setSpacing(doc, { gap: doc.collage!.gap })).toBe(doc);
    expect(applyCollage(doc)).toBe(doc);
  });

  test('grows with a design that is scaled', () => {
    const doc = resizeDoc(
      chooseLayout(square(), '2-columns'),
      { width: 2000, height: 2000 },
      'scale'
    );
    expect(doc.collage).toMatchObject({ gap: 40, padding: 40 });
    expect(cellItems(doc)[0]).toMatchObject({ w: 940, h: 1920 });
  });

  test('follows the size of the design', () => {
    const doc = resizeDoc(
      chooseLayout(square(), '2-columns'),
      { width: 2000, height: 500 },
      'keep'
    );
    const [a, b] = cellItems(doc) as [PhotoItem, PhotoItem];
    expect([a.w, a.h, b.x]).toEqual([970, 460, 1495]);
  });
});

describe('a cell', () => {
  const doc = chooseLayout(square({ items: [photo('a')] }), '2-columns');
  const [first, second] = cellItems(doc) as [PhotoItem, PhotoItem];

  test('cannot be moved or deleted while it is locked', () => {
    expect(moveItems(doc, [first.id], 10, 0)).toBe(doc);
    expect(removeItems(doc, [first.id])).toBe(doc);
  });

  test('leaves the collage when it is unlocked and moved', () => {
    const unlocked = setLock(doc, [first.id], 'none');
    const moved = moveItems(unlocked, [first.id], 10, 0);
    expect(cellItems(moved).map((item) => item.id)).toEqual([second.id]);
    // The gap then leaves it where it is.
    expect(setSpacing(moved, { gap: 50 }).items[0]).toBe(moved.items[0]);
  });

  test('stays one for a change that moves nothing', () => {
    const unlocked = setLock(doc, [first.id], 'none');
    const changed = updateItems(unlocked, [first.id], { opacity: 0.5, x: first.x });
    expect(cellItems(changed)).toHaveLength(2);
  });

  test('is not copied as a cell', () => {
    const copied = duplicateItems(doc, [first.id], () => ({})).doc;
    expect(cellItems(copied)).toHaveLength(2);
  });

  test('swaps only its photo and adjustments', () => {
    const bright = { brightness: 20, contrast: 0, saturation: 0, warmth: 0 };
    const adjusted = updateItems(doc, [first.id], { adjust: bright });
    const swapped = swapCells(adjusted, first.id, second.id);
    const [a, b] = cellItems(swapped) as [PhotoItem, PhotoItem];
    expect([a.content, a.x]).toEqual([null, first.x]);
    expect([b.content?.assetId, b.adjust, b.x]).toEqual(['a', bright, second.x]);
    expect(swapCells(setLock(doc, [second.id], 'all'), first.id, second.id).items[0]).toBe(first);
  });
});

describe('adding photos to a collage', () => {
  test('fills the empty cells first, and puts the rest on top', () => {
    const doc = chooseLayout(square({ items: [photo('a')] }), '3-columns');
    const added = addPhotos(doc, ['b', 'c', 'd'].map(newPhoto), spot);
    expect(assetsOf(added.doc)).toEqual(['a', 'b', 'c']);
    expect(added.ids).toHaveLength(3);
    expect((added.doc.items.at(-1) as PhotoItem).cell).toBeNull();
  });

  test('takes the frame that they are dropped on first', () => {
    const doc = chooseLayout(square(), '3-columns');
    const frame = cellItems(doc)[2]!.id;
    const added = addPhotos(doc, ['a', 'b'].map(newPhoto), { ...spot, frame });
    expect(assetsOf(added.doc)).toEqual(['b', null, 'a']);
  });
});

test('a collage in a circle design is clipped to the circle', () => {
  const doc = setDesignShape(chooseLayout(square(), '4-grid'), shapeChoice('circle'), 'keep');
  const corner = cellItems(doc)[0]!;
  // The corner of the first cell is outside the circle, so nothing is there.
  expect(itemsAt(doc, { x: corner.x - corner.w / 2 + 1, y: corner.y - corner.h / 2 + 1 })).toEqual(
    []
  );
  expect(itemsAt(doc, corner)[0]?.id).toBe(corner.id);
});
