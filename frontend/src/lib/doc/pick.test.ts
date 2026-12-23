import { describe, expect, test } from 'vitest';
import { createDoc, createShape } from './create.ts';
import { itemsAt, itemsTouching } from './pick.ts';

const square = (options: Parameters<typeof createShape>[0]) =>
  createShape({ x: 500, y: 500, w: 200, h: 200, ...options });
const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe('itemsAt', () => {
  test('gives every item under the point, the front one first', () => {
    const doc = createDoc({ items: [square({ id: 'back' }), square({ id: 'front' })] });
    expect(ids(itemsAt(doc, { x: 500, y: 500 }))).toEqual(['front', 'back']);
  });

  test('leaves out what is hidden or wholly locked, not what is locked in place', () => {
    const doc = createDoc({
      items: [
        square({ id: 'position', lock: 'position' }),
        square({ id: 'all', lock: 'all' }),
        square({ id: 'hidden', visible: false })
      ]
    });
    expect(ids(itemsAt(doc, { x: 500, y: 500 }))).toEqual(['position']);
  });

  test('follows the shape, the rotation and the flip', () => {
    const star = square({ shape: { kind: 'ellipse' } });
    expect(itemsAt(createDoc({ items: [star] }), { x: 405, y: 405 })).toEqual([]);
    const turned = createDoc({ items: [square({ rotation: 45 })] });
    expect(itemsAt(turned, { x: 405, y: 405 })).toEqual([]);
    expect(itemsAt(turned, { x: 500, y: 370 })).toHaveLength(1);
    // A triangle points up, so a flipped one is narrow at the bottom.
    const shape = { kind: 'polygon', sides: 3 } as const;
    const flipped = createDoc({ items: [square({ shape, flipY: true })] });
    expect(itemsAt(flipped, { x: 420, y: 420 })).toHaveLength(1);
    expect(itemsAt(flipped, { x: 420, y: 580 })).toEqual([]);
  });

  test('finds nothing outside the design shape', () => {
    const doc = createDoc({ shape: { kind: 'ellipse' }, items: [square({ x: 0, y: 0 })] });
    expect(itemsAt(doc, { x: 50, y: 50 })).toEqual([]);
  });
});

describe('itemsTouching', () => {
  test('takes what the rectangle touches, turned items as they are turned', () => {
    const doc = createDoc({ items: [square({ id: 'turned', rotation: 45 })] });
    // Inside the upright bounds of the turned square, but beside the square itself.
    expect(itemsTouching(doc, { x: 360, y: 360, w: 40, h: 40 })).toEqual([]);
    expect(ids(itemsTouching(doc, { x: 480, y: 340, w: 40, h: 40 }))).toEqual(['turned']);
    expect(itemsTouching(doc, { x: 0, y: 0, w: 1000, h: 1000 })).toHaveLength(1);
    expect(itemsTouching(doc, { x: 490, y: 490, w: 1, h: 1 })).toHaveLength(1);
  });

  test('a rectangle that is still a line or a point touches too', () => {
    const doc = createDoc({ items: [square({})] });
    expect(itemsTouching(doc, { x: 0, y: 500, w: 900, h: 0 })).toHaveLength(1);
    expect(itemsTouching(doc, { x: 500, y: 500, w: 0, h: 0 })).toHaveLength(1);
    expect(itemsTouching(doc, { x: 0, y: 300, w: 900, h: 0 })).toEqual([]);
  });

  test('leaves out what the design shape hides', () => {
    const everything = { x: -2000, y: -2000, w: 6000, h: 6000 };
    const size = { width: 1000, height: 1000 };
    const outside = square({ id: 'outside', x: -300 });
    const across = square({ id: 'across', x: 0 });
    const doc = createDoc({ ...size, items: [outside, across] });
    expect(ids(itemsTouching(doc, everything))).toEqual(['across']);
    // The rectangle only meets the part that is not drawn.
    expect(itemsTouching(doc, { x: -90, y: 450, w: 50, h: 50 })).toEqual([]);

    const inCorner = square({ x: 60, y: 60, w: 100, h: 100 });
    const at = (shape: Parameters<typeof createDoc>[0]) =>
      itemsTouching(createDoc({ ...size, items: [inCorner], ...shape }), everything).length;
    expect(at({ shape: { kind: 'rect', radius: 0 } })).toBe(1);
    expect(at({ shape: { kind: 'rect', radius: 1 } })).toBe(0);
    expect(at({ shape: { kind: 'ellipse' } })).toBe(0);

    // Between two points of a star, with parts of the star on both sides.
    const notch = square({ x: 500, y: 960, w: 60, h: 60 });
    const star = { kind: 'star', points: 5, inner: 0.4 } as const;
    expect(at({ shape: star, items: [notch] })).toBe(0);
    expect(at({ shape: star, items: [square({})] })).toBe(1);
  });
});
