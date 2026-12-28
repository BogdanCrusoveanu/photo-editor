import { describe, expect, test } from 'vitest';
import { createDoc, createShape } from './create.ts';
import { shapeChoice, SHAPES } from './presets.ts';
import { designSchema } from './schema.ts';
import { defaultBox, drawnBox, shapeItem, useAsFrame } from './shapeItems.ts';

const doc = createDoc({ width: 1000, height: 800 });

test('every shape can be added, and is a valid item', () => {
  const items = SHAPES.map((choice) =>
    shapeItem(choice, defaultBox(doc, choice, { x: 500, y: 400 }))
  );
  expect(() => designSchema.parse({ ...doc, items })).not.toThrow();
  expect(items.map((item) => item.name)).toEqual(SHAPES.map((choice) => choice.label));
});

test('a default box is regular, but a rectangle and an oval are wider than high', () => {
  const at = { x: 500, y: 400 };
  expect(defaultBox(doc, shapeChoice('circle'), at)).toMatchObject({ w: 320, h: 320 });
  expect(defaultBox(doc, shapeChoice('rectangle'), at)).toMatchObject({ w: 320, h: 213.33 });
  // The sides of a triangle are equally long.
  expect(defaultBox(doc, shapeChoice('triangle'), at)).toMatchObject({ w: 320, h: 277.13 });
});

describe('drawing', () => {
  const rectangle = shapeChoice('rectangle');

  test('goes from corner to corner, in every direction', () => {
    expect(drawnBox({ x: 100, y: 100 }, { x: 300, y: 150 }, rectangle, false)).toEqual({
      x: 200,
      y: 125,
      w: 200,
      h: 50
    });
    expect(drawnBox({ x: 100, y: 100 }, { x: 60, y: 20 }, rectangle, false)).toEqual({
      x: 80,
      y: 60,
      w: 40,
      h: 80
    });
  });

  test('is regular when asked, and always for a square', () => {
    const from = { x: 0, y: 0 };
    const to = { x: -200, y: 50 };
    const square = { x: -100, y: 100, w: 200, h: 200 };
    expect(drawnBox(from, to, rectangle, true)).toEqual(square);
    expect(drawnBox(from, to, shapeChoice('square'), false)).toEqual(square);
  });

  test('keeps the proportions of a regular polygon, also when tiny', () => {
    const triangle = shapeChoice('triangle');
    const ratio = 2 / Math.sqrt(3);
    for (const to of [
      { x: 200, y: 10 },
      { x: 0, y: 0 }
    ]) {
      const { w, h } = drawnBox({ x: 0, y: 0 }, to, triangle, true);
      expect(w / h).toBeCloseTo(ratio, 2);
      expect(h).toBeGreaterThanOrEqual(4);
    }
  });

  test('never gets smaller than an item can be', () => {
    expect(drawnBox({ x: 0, y: 0 }, { x: 100, y: 0 }, rectangle, false)).toMatchObject({ h: 4 });
    expect(drawnBox({ x: 0, y: 0 }, { x: 0, y: 0 }, rectangle, true)).toMatchObject({ w: 4, h: 4 });
  });
});

test('a frame has the place, shape and stroke of the shape that it was', () => {
  const stroke = { width: 5, color: '#ff0000' };
  const item = createShape({ name: 'Star', x: 10, rotation: 30, flipY: true, stroke });
  const before = createDoc({ items: [createShape(), item, createShape()] });
  const after = useAsFrame(before, item.id);
  const { id, name, x, y, w, h, rotation, flipY, shape } = item;
  expect(after.items[1]).toMatchObject({ id, name, x, y, w, h, rotation, flipY, shape, stroke });
  expect(after.items[1]).toMatchObject({ kind: 'photo', content: null });
  expect(after.items[1]).not.toHaveProperty('fill');
  expect(() => designSchema.parse(after)).not.toThrow();
  expect(useAsFrame(after, item.id)).toBe(after);
});

test('a shape that is locked in place can become a frame', () => {
  const before = createDoc({ items: [createShape({ lock: 'position' })] });
  const after = useAsFrame(before, before.items[0]!.id);
  expect(after.items[0]).toMatchObject({ kind: 'photo', lock: 'position' });
});

test('a shape that is locked for changes stays one', () => {
  const before = createDoc({ items: [createShape({ lock: 'all' })] });
  expect(useAsFrame(before, before.items[0]!.id)).toBe(before);
});
