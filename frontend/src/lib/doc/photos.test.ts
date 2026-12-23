import { describe, expect, test } from 'vitest';
import { createDoc, createPhoto, createShape } from './create.ts';
import { cornerPoints, placeImage, rotatePoint } from './geometry.ts';
import {
  addFrame,
  addPhotos,
  chooseShape,
  fillDesign,
  matchRatio,
  movePhoto,
  photosIn,
  replacePhoto,
  resetPosition,
  setFit,
  withoutPhoto,
  zoomPhoto,
  type NewPhoto,
  type Spot
} from './photos.ts';
import { shapeChoice, type ShapeId } from './presets.ts';
import { pointInShape } from './shapes.ts';
import type { DesignDoc, PhotoItem } from './types.ts';

const photo = (assetId: string, width = 4000, height = 2000): NewPhoto => ({
  assetId,
  name: `Photo ${assetId}`,
  width,
  height
});
const spot = (more: Partial<Spot> = {}): Spot => ({
  at: { x: 500, y: 500 },
  frame: null,
  fills: false,
  ...more
});
const content = (assetId: string, more: object = {}) =>
  ({ assetId, fit: 'cover', zoom: 1, panX: 0, panY: 0, ...more }) as PhotoItem['content'];

const design = (options: Parameters<typeof createDoc>[0] = {}) =>
  createDoc({ width: 1000, height: 1000, ...options });
const item = (doc: DesignDoc, id: string) => doc.items.find((item) => item.id === id) as PhotoItem;

describe('adding photos', () => {
  test('the first one in an empty circle fills it, and the next is smaller and on top', () => {
    const circle = design({ shape: { kind: 'ellipse' } });
    const first = addPhotos(circle, [photo('a')], spot({ fills: true }));
    expect(first.doc.items).toHaveLength(1);
    expect(item(first.doc, first.ids[0]!)).toMatchObject({
      name: 'Photo a',
      x: 500,
      y: 500,
      w: 1000,
      h: 1000,
      content: content('a')
    });
    const second = addPhotos(first.doc, [photo('b')], spot());
    expect(second.doc.items.map((item) => item.id)).toEqual([...first.ids, ...second.ids]);
    expect(item(second.doc, second.ids[0]!)).toMatchObject({ x: 500, y: 500, w: 600, h: 300 });
  });

  test.each([
    ['wide', 4000, 1000, 600, 150],
    ['tall', 1000, 4000, 150, 600],
    ['small', 120, 80, 120, 80],
    ['a line', 8000, 1, 600, 4]
  ])('a %s photo keeps its ratio and takes at most 60%%', (_, width, height, w, h) => {
    const { doc, ids } = addPhotos(design(), [photo('a', width, height)], spot());
    expect(item(doc, ids[0]!)).toMatchObject({ w, h });
  });

  test('several are 24 px apart, the last one in front', () => {
    const photos = ['a', 'b', 'c'].map((id) => photo(id));
    const { doc, ids } = addPhotos(design(), photos, spot({ at: { x: 300, y: 400 } }));
    expect(doc.items.map((item) => item.id)).toEqual(ids);
    expect(doc.items.map(({ x, y }) => [x, y])).toEqual([
      [300, 400],
      [324, 424],
      [348, 448]
    ]);
  });

  test('of several in an empty design the first fills it', () => {
    const { doc } = addPhotos(design(), [photo('a'), photo('b')], spot({ fills: true }));
    expect(doc.items.map((item) => item.w)).toEqual([1000, 600]);
  });

  test('a photo that fills goes behind what was added while it was uploaded', () => {
    const before = design({ items: [createShape({ id: 's' })] });
    const { doc, ids } = addPhotos(before, [photo('a')], spot({ fills: true }));
    expect(doc.items.map((item) => item.id)).toEqual([ids[0], 's']);
  });

  test('a photo dropped beside the design still shows', () => {
    const star = design({ shape: { kind: 'star', points: 5, inner: 0.3 } });
    for (const at of [
      { x: -400, y: -400 },
      { x: 20, y: 980 },
      { x: 3000, y: 500 }
    ]) {
      const { doc, ids } = addPhotos(star, [photo('a', 10, 10)], spot({ at }));
      const { x, y } = item(doc, ids[0]!);
      expect(pointInShape(star.shape, 1000, 1000, x, y)).toBe(true);
    }
  });

  test('nothing to add changes nothing', () => {
    const doc = design();
    expect(addPhotos(doc, [], spot({ fills: true }))).toEqual({ doc, ids: [] });
  });
});

describe('an empty frame', () => {
  const frame = createPhoto({ id: 'f', x: 200, y: 200, rotation: 20, shape: { kind: 'heart' } });

  test('takes the first photo and stays as it is', () => {
    const doc = design({ items: [frame, createShape({ id: 's' })] });
    const { doc: next, ids } = addPhotos(doc, [photo('a'), photo('b')], spot({ frame: 'f' }));
    expect(ids[0]).toBe('f');
    expect(next.items.map((item) => item.id)).toEqual(['f', 's', ids[1]]);
    expect(item(next, 'f')).toEqual({ ...frame, content: content('a') });
  });

  test.each([
    ['was filled', [{ ...frame, content: content('x') }]],
    ['was locked', [{ ...frame, lock: 'all' as const }]],
    ['is gone', []]
  ])('that %s in the meantime is left alone, and the photo goes on top', (_, items) => {
    const doc = design({ items });
    const { doc: next, ids } = addPhotos(doc, [photo('a')], spot({ frame: 'f' }));
    expect(next.items.slice(0, -1)).toEqual(items);
    expect(item(next, ids[0]!)).toMatchObject({ x: 500, y: 500, w: 600, h: 300 });
  });
});

describe('replacing a photo', () => {
  const old = createPhoto({
    id: 'p',
    w: 300,
    h: 200,
    rotation: 30,
    shape: { kind: 'ellipse' },
    lock: 'position',
    content: content('a', { fit: 'contain', zoom: 3, panX: 1, panY: -0.5 })
  });

  test('keeps frame, shape, fit and lock, and resets zoom and pan', () => {
    const next = replacePhoto(design({ items: [old] }), 'p', 'b');
    expect(item(next, 'p')).toEqual({ ...old, content: content('b', { fit: 'contain' }) });
  });

  test('does nothing to a locked photo, or to something else', () => {
    const locked = design({ items: [{ ...old, lock: 'all' }, createShape({ id: 's' })] });
    expect(replacePhoto(locked, 'p', 'b')).toBe(locked);
    expect(replacePhoto(locked, 's', 'b')).toBe(locked);
  });
});

describe('filling the design', () => {
  const small = createPhoto({
    id: 'p',
    x: 10,
    rotation: 45,
    content: content('a', { fit: 'contain' })
  });

  test('makes the frame as large as the design', () => {
    const next = fillDesign(design({ height: 501, items: [small] }), 'p');
    expect(item(next, 'p')).toEqual({
      ...small,
      x: 500,
      y: 250.5,
      w: 1000,
      h: 501,
      rotation: 0,
      content: content('a')
    });
    expect(fillDesign(next, 'p')).toBe(next);
  });

  test('needs a photo that can be moved', () => {
    for (const other of [
      { ...small, lock: 'position' as const },
      { ...small, content: null }
    ]) {
      const doc = design({ items: [other] });
      expect(fillDesign(doc, 'p')).toBe(doc);
    }
  });
});

describe('fitting a photo into its frame', () => {
  const zoomed = content('a', { zoom: 2, panX: 0.5, panY: -0.25 });
  const framed = (more: Partial<PhotoItem> = {}) =>
    design({
      items: [createPhoto({ id: 'p', x: 500, y: 500, w: 300, h: 200, content: zoomed, ...more })]
    });
  const choose = (doc: DesignDoc, id: ShapeId) => chooseShape(doc, 'p', shapeChoice(id));

  test('square and circle take the shorter side, the others keep the size', () => {
    const size = (id: ShapeId) => {
      const { w, h } = item(choose(framed(), id), 'p');
      return [w, h];
    };
    for (const id of ['square', 'circle'] as const) expect(size(id)).toEqual([200, 200]);
    for (const id of [
      'rectangle',
      'rounded',
      'oval',
      'triangle',
      'hexagon',
      'star',
      'heart'
    ] as const)
      expect(size(id)).toEqual([300, 200]);
  });

  test('from circle to heart and back keeps zoom and pan', () => {
    const circle = choose(framed(), 'circle');
    const heart = choose(circle, 'heart');
    expect(item(heart, 'p')).toMatchObject({ shape: { kind: 'heart' }, content: zoomed });
    expect(choose(heart, 'circle')).toEqual(circle);
  });

  test('a frame that is locked in place takes only shapes that keep its size', () => {
    const doc = framed({ lock: 'position' });
    expect(choose(doc, 'circle')).toBe(doc);
    expect(item(choose(doc, 'oval'), 'p').shape).toEqual({ kind: 'ellipse' });
    const square = framed({ lock: 'position', w: 200 });
    expect(item(choose(square, 'circle'), 'p')).toMatchObject({
      shape: { kind: 'ellipse' },
      w: 200
    });
    const locked = framed({ lock: 'all', w: 200 });
    expect(choose(locked, 'circle')).toBe(locked);
  });

  test('an empty frame has a shape, but nothing to fit', () => {
    const doc = framed({ content: null });
    expect(item(choose(doc, 'star'), 'p')).toMatchObject({
      shape: { kind: 'star' },
      content: null
    });
    expect(setFit(doc, 'p', 'contain')).toBe(doc);
    expect(resetPosition(doc, 'p')).toBe(doc);
    expect(matchRatio(doc, 'p', { width: 3, height: 2 })).toBe(doc);
    expect(movePhoto(doc, 'p', { width: 3, height: 2 }, { scale: 2 })).toBe(doc);
  });

  test('fill and fit keep zoom and pan, and a reset keeps the fit', () => {
    const doc = setFit(framed(), 'p', 'contain');
    expect(item(doc, 'p').content).toEqual({ ...zoomed, fit: 'contain' });
    expect(setFit(doc, 'p', 'contain')).toBe(doc);
    const reset = resetPosition(doc, 'p');
    expect(item(reset, 'p').content).toEqual(content('a', { fit: 'contain' }));
    expect(resetPosition(reset, 'p')).toBe(reset);
  });

  test.each([
    ['wide', 600, 200, 300, 100],
    ['tall', 100, 400, 50, 200]
  ])('the frame can match a %s photo, all of which then shows', (_, width, height, w, h) => {
    const shape = { kind: 'heart' } as const;
    const doc = matchRatio(framed({ shape, rotation: 30 }), 'p', { width, height });
    const after = item(doc, 'p');
    expect(after).toMatchObject({
      x: 500,
      y: 500,
      w,
      h,
      rotation: 30,
      shape,
      content: content('a')
    });
    expect(placeImage(w, h, width, height, after.content!)).toEqual({ x: 0, y: 0, w, h });
    expect(matchRatio(doc, 'p', { width, height })).toBe(doc);
    const locked = framed({ lock: 'position' });
    expect(matchRatio(locked, 'p', { width, height })).toBe(locked);
  });

  // On screen, so in the design and not in the item, whose own axes can point anywhere.
  test.each(
    [0, 90, 180, -90, 37].flatMap((rotation) =>
      [false, true].flatMap((flipX) => [false, true].map((flipY) => ({ rotation, flipX, flipY })))
    )
  )('a drag to the right moves the photo right: %o', (turn) => {
    const size = { width: 400, height: 400 };
    const doc = framed({ ...turn, content: content('a', { zoom: 3 }) });
    /** Where the middle of the photo is in the design. */
    const middle = (doc: DesignDoc) => {
      const it = item(doc, 'p');
      const box = placeImage(it.w, it.h, size.width, size.height, it.content!);
      const dx = (box.x + box.w / 2 - it.w / 2) * (it.flipX ? -1 : 1);
      const dy = (box.y + box.h / 2 - it.h / 2) * (it.flipY ? -1 : 1);
      return rotatePoint({ x: it.x + dx, y: it.y + dy }, it, it.rotation);
    };
    const from = { x: 480, y: 510 };
    const moved = movePhoto(doc, 'p', size, { from, to: { x: from.x + 40, y: from.y } });
    expect(middle(moved).x - middle(doc).x).toBeCloseTo(40, 2);
    expect(middle(moved).y - middle(doc).y).toBeCloseTo(0, 2);
    expect(cornerPoints(item(moved, 'p'))).toEqual(cornerPoints(item(doc, 'p')));
  });

  test('the zoom can be set around the middle, also of a photo whose size is not known', () => {
    const size = { width: 400, height: 400 };
    const doc = framed({ content: content('a', { zoom: 2, panX: 0.5 }) });
    const around = zoomPhoto(doc, 'p', size, 4);
    expect(around).toEqual(movePhoto(doc, 'p', size, { scale: 2 }));
    expect(item(around, 'p').content!.panX).not.toBe(0.5);
    const zoom = (to: number) => item(zoomPhoto(doc, 'p', null, to), 'p').content;
    expect(zoom(4)).toEqual(content('a', { zoom: 4, panX: 0.5 }));
    expect([zoom(0)!.zoom, zoom(99)!.zoom]).toEqual([1, 10]);
    expect(zoomPhoto(doc, 'p', null, 2)).toBe(doc);
    const locked = framed({ lock: 'all' });
    expect(zoomPhoto(locked, 'p', null, 4)).toBe(locked);
  });

  test('a lock on the position lets the photo move, a full lock does not', () => {
    const size = { width: 400, height: 400 };
    const position = framed({ lock: 'position' });
    expect(movePhoto(position, 'p', size, { scale: 2 })).not.toBe(position);
    const all = framed({ lock: 'all' });
    expect(movePhoto(all, 'p', size, { scale: 2 })).toBe(all);
  });
});

test('an empty frame is added on top, where it shows', () => {
  const doc = design({ height: 600, items: [createShape({ id: 's' })] });
  const { doc: next, id } = addFrame(doc, { x: 400, y: 300 });
  expect(next.items.map((item) => item.id)).toEqual(['s', id]);
  expect(item(next, id)).toMatchObject({ x: 400, y: 300, w: 300, h: 300, content: null });
  const { doc: beside, id: other } = addFrame(doc, { x: -900, y: 300 });
  const { x, y } = item(beside, other);
  expect(pointInShape(doc.shape, 1000, 600, x, y)).toBe(true);
});

test('a photo that is deleted for good leaves empty frames', () => {
  const doc = design({
    items: [
      createPhoto({ id: 'p', content: content('a'), lock: 'all' }),
      createPhoto({ id: 'q', content: content('b') })
    ]
  });
  const next = withoutPhoto(doc, 'a');
  expect(item(next, 'p')).toEqual({ ...item(doc, 'p'), content: null });
  expect(next.items[1]).toBe(doc.items[1]);
  expect(withoutPhoto(next, 'a')).toBe(next);
  expect([photosIn(doc), photosIn(next)]).toEqual([['a', 'b'], ['b']]);
});
