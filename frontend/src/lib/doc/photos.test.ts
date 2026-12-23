import { describe, expect, test } from 'vitest';
import { createDoc, createPhoto, createShape } from './create.ts';
import {
  addPhotos,
  fillDesign,
  photosIn,
  replacePhoto,
  withoutPhoto,
  type NewPhoto,
  type Spot
} from './photos.ts';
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
