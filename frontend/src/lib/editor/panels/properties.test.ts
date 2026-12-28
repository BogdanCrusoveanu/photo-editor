import { describe, expect, test } from 'vitest';
import { createDoc, createShape } from '#lib/doc/create.ts';
import { fromPx } from '#lib/doc/geometry.ts';
import type { Item } from '#lib/doc/types.ts';
import { sliding } from '../sliding.ts';
import { EditorStore } from '../store.svelte.ts';
import { geometryOf, parseLength, setPosition, setSize, shared } from './properties.ts';

const item = (more: Partial<Item> = {}) =>
  createShape({ id: 'a', x: 300, y: 200, w: 200, h: 100, ...(more as object) });
const other = (more: Partial<Item> = {}) => item({ id: 'b', x: 700, y: 500, w: 100, ...more });
const docOf = (...items: Item[]) => createDoc({ width: 1000, height: 1000, items });
const read = (items: readonly Item[]) => geometryOf(items, null);

describe('one item', () => {
  test('x and y are the top left corner of the unturned box', () => {
    expect(read([item({ rotation: 30 })])).toEqual({
      x: 200,
      y: 150,
      w: 200,
      h: 100,
      rotation: 30
    });
    const doc = setPosition(docOf(item()), ['a'], 'x', 0);
    expect(doc.items[0]).toMatchObject({ x: 100, y: 200 });
  });

  test('a width with the ratio locked changes the height and keeps the corner', () => {
    const doc = setSize(docOf(item()), ['a'], 'w', 500, true);
    expect(read(doc.items)).toMatchObject({ x: 200, y: 150, w: 500, h: 250 });
  });

  test('without the lock the height stays', () => {
    const doc = setSize(docOf(item()), ['a'], 'w', 500, false);
    expect(read(doc.items)).toMatchObject({ x: 200, y: 150, w: 500, h: 100 });
  });

  test('no side gets shorter than 4 px, and the ratio stays', () => {
    const doc = setSize(docOf(item()), ['a'], 'w', 1, true);
    expect(read(doc.items)).toMatchObject({ x: 200, y: 150, w: 8, h: 4 });
    expect(setSize(docOf(item()), ['a'], 'h', 1, false).items[0]).toMatchObject({ w: 200, h: 4 });
  });

  test('a value that is no number changes nothing', () => {
    const doc = docOf(item());
    expect(setSize(doc, ['a'], 'w', NaN, true)).toBe(doc);
    expect(setPosition(doc, ['a'], 'x', NaN)).toBe(doc);
  });

  test('during a drag it shows where the drag is', () => {
    const live = { kind: 'move', x: 400, y: 300, w: 200, h: 100, rotation: 0 } as const;
    expect(geometryOf([item()], { ...live, pointer: { x: 0, y: 0 } })).toMatchObject({
      x: 300,
      y: 250
    });
  });
});

describe('several items', () => {
  test('equal values show, different ones are mixed', () => {
    const shown = read([item(), other()]);
    expect(shown).toMatchObject({ x: 200, y: 150, h: 100, rotation: 0 });
    expect(shown.w).toBeNaN();
    expect(shared([1, 1.001])).toBe(1);
  });

  test('a width goes to each of them', () => {
    const doc = setSize(docOf(item(), other()), ['a', 'b'], 'w', 400, false);
    expect(doc.items.map((i) => i.w)).toEqual([400, 400]);
  });

  test('a position moves them together, and leaves what is locked', () => {
    const locked = item({ id: 'c', x: 50, lock: 'position' });
    const doc = setPosition(docOf(item(), other(), locked), ['a', 'b', 'c'], 'x', 0);
    expect(doc.items.map((i) => i.x)).toEqual([100, 500, 50]);
    expect(read(doc.items).x).toBe(0);
  });
});

describe('lengths', () => {
  test('5 cm at 300 DPI is 590.55 px', () => {
    const px = parseLength('5 cm', 'px', 300)!;
    expect(px).toBeCloseTo(590.55, 2);
    expect(parseLength('5', 'cm', 300)).toBe(px);
    expect(fromPx(px, 'cm', 300)).toBeCloseTo(5, 10);
    expect(setSize(docOf(item()), ['a'], 'w', px, false).items[0]!.w).toBe(590.55);
  });

  test('sums and other units work', () => {
    expect(parseLength('10/2', 'mm', 254)).toBe(50);
    expect(parseLength('1 in', 'px', 300)).toBe(300);
    expect(parseLength('2*100 px', 'inch', 300)).toBe(200);
    expect(parseLength('5 m', 'px', 300)).toBeNull();
    expect(parseLength('cm', 'px', 300)).toBeNull();
  });
});

test('one slide is one undo step', () => {
  const store = new EditorStore(docOf(item()));
  const events = sliding(store, 'Resize', (doc, w) => setSize(doc, ['a'], 'w', w, true));
  for (const width of [300, 400, 500]) events.onpreview(width);
  events.oncommit(500);
  expect(store.doc.items[0]).toMatchObject({ w: 500, h: 250 });
  store.undo();
  expect(store.doc.items[0]).toMatchObject({ w: 200, h: 100 });
  expect(store.canUndo).toBe(false);
});
