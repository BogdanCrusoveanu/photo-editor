import { describe, expect, test } from 'vitest';
import { alignItems, distributeItems } from './align.ts';
import { createDoc, createShape } from './create.ts';
import { rotatedBounds } from './geometry.ts';
import type { DesignDoc } from './types.ts';

const shape = (id: string, x: number, more: Parameters<typeof createShape>[0] = {}) =>
  createShape({ id, x, y: x, w: 100, h: 100, ...more });
const doc = (...items: ReturnType<typeof shape>[]) =>
  createDoc({ width: 1000, height: 800, items });
const xs = ({ items }: DesignDoc) => items.map((item) => item.x);
const ys = ({ items }: DesignDoc) => items.map((item) => item.y);

describe('align', () => {
  test('one item goes to the design', () => {
    const one = doc(shape('a', 300));
    expect(xs(alignItems(one, ['a'], 'left'))).toEqual([50]);
    expect(xs(alignItems(one, ['a'], 'center'))).toEqual([500]);
    expect(ys(alignItems(one, ['a'], 'bottom'))).toEqual([750]);
  });

  test('several go to the box around them', () => {
    const two = doc(shape('a', 100), shape('b', 500, { w: 200, h: 200 }));
    expect(xs(alignItems(two, ['a', 'b'], 'right'))).toEqual([550, 500]);
    expect(ys(alignItems(two, ['a', 'b'], 'middle'))).toEqual([325, 325]);
  });

  test('a turned item lines up with its bounding box', () => {
    const turned = doc(shape('a', 300, { rotation: 45 }));
    const [item] = alignItems(turned, ['a'], 'top').items;
    expect(rotatedBounds(item!).y).toBeCloseTo(0, 1);
  });

  test('a locked item stays and counts, a hidden one does neither', () => {
    const three = doc(
      shape('a', 100, { lock: 'position' }),
      shape('b', 500),
      shape('c', 900, { visible: false })
    );
    expect(xs(alignItems(three, ['a', 'b', 'c'], 'left'))).toEqual([100, 100, 900]);
  });

  test('nothing to do gives the same design', () => {
    const one = doc(shape('a', 50));
    expect(alignItems(one, ['a'], 'left')).toBe(one);
  });
});

describe('distribute', () => {
  test('makes the gaps equal between the first and the last', () => {
    const three = doc(shape('c', 700), shape('a', 100), shape('b', 200, { w: 200 }));
    expect(xs(distributeItems(three, ['a', 'b', 'c'], 'x'))).toEqual([700, 100, 400]);
    expect(ys(distributeItems(three, ['a', 'b', 'c'], 'y'))).toEqual([700, 100, 400]);
  });

  test('a locked item in between stays, with the others spread around it', () => {
    const five = doc(
      shape('a', 100),
      shape('b', 120),
      shape('c', 400, { lock: 'all' }),
      shape('d', 420),
      shape('e', 800)
    );
    const ids = ['a', 'b', 'c', 'd', 'e'];
    expect(xs(distributeItems(five, ids, 'x'))).toEqual([100, 250, 400, 600, 800]);
  });

  test('leaves hidden items out, and takes turned ones by their bounding box', () => {
    const four = doc(
      shape('a', 100),
      shape('b', 200, { rotation: 45 }),
      shape('c', 300, { visible: false }),
      shape('d', 700)
    );
    const [, b, c] = distributeItems(four, ['a', 'b', 'c', 'd'], 'x').items;
    expect(b!.x).toBeCloseTo(400);
    expect(c!.x).toBe(300);
  });

  test('needs three', () => {
    const two = doc(shape('a', 100), shape('b', 500));
    expect(distributeItems(two, ['a', 'b'], 'x')).toBe(two);
  });
});
