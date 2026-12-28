import { describe, expect, test } from 'vitest';
import { createShape, createText } from '#lib/doc/create.ts';
import {
  frameLimits,
  limitFrame,
  minimumFrame,
  scalesEvenlyOnly,
  type Frame
} from './transformer.ts';

const old: Frame = { x: 100, y: 100, width: 200, height: 100, rotation: 0 };
const limits = { minWidth: 4, minHeight: 4, centred: false };

describe('limitFrame', () => {
  test('leaves a size that is large enough', () => {
    const next = { ...old, width: 50 };
    expect(limitFrame(old, next, { ...limits, anchor: 'middle-right' })).toBe(next);
  });

  test('stops at the minimum and keeps the edge across from the handle', () => {
    // The left edge was dragged past the right one, which is at 300.
    const next = { ...old, x: 350, width: -50 };
    const result = limitFrame(old, next, { ...limits, anchor: 'middle-left' });
    expect(result).toMatchObject({ x: 296, width: 4, height: 100 });
    const right = limitFrame(old, { ...old, width: -50 }, { ...limits, anchor: 'middle-right' });
    expect(right).toMatchObject({ x: 100, width: 4 });
  });

  test('keeps the ratio of a corner resize', () => {
    const next = { ...old, width: 2, height: 1 };
    const result = limitFrame(old, next, { ...limits, anchor: 'bottom-right' });
    expect(result).toMatchObject({ x: 100, y: 100, width: 8, height: 4 });
  });

  test('works along the axes of a turned box, and from the centre', () => {
    const turned = { ...old, rotation: Math.PI / 2 };
    const next = { ...turned, height: 2 };
    const result = limitFrame(turned, next, { ...limits, anchor: 'top-center' });
    // The box's down is the screen's left.
    expect(result.x).toBeCloseTo(102);
    expect(result.y).toBeCloseTo(100);
    const centred = limitFrame(
      old,
      { ...old, width: 0 },
      {
        ...limits,
        anchor: 'middle-left',
        centred: true
      }
    );
    expect(centred).toMatchObject({ x: 98, width: 4 });
  });
});

test('a corner stops at the largest and smallest size of a text, the opposite one staying', () => {
  const size = { width: old.width, height: old.height };
  const text = createText({ w: 200, h: 100, size: 1000 });
  const corner = frameLimits(size, [text], 'top-left');
  expect(corner).toEqual({ minWidth: 4, minHeight: 4, maxWidth: 400, maxHeight: 200 });
  // Dragged up and left to three times the size. The bottom right corner is at 300, 200.
  const next = { ...old, x: -300, y: -100, width: 600, height: 300 };
  const result = limitFrame(old, next, { ...corner, anchor: 'top-left', centred: false });
  expect(result).toMatchObject({ x: -100, y: 0, width: 400, height: 200 });
  // A side handle changes the width alone, so the size does not limit it.
  expect(frameLimits(size, [text], 'middle-right')).toEqual(minimumFrame(size, [text]));
});

test('the minimum of a box follows the smallest item in it', () => {
  const items = [createShape({ w: 100, h: 40 }), createShape({ w: 20, h: 200 })];
  expect(minimumFrame({ width: 300, height: 200 }, items)).toEqual({ minWidth: 60, minHeight: 20 });
});

test('in a box of several, an item on its side counts with its sides swapped', () => {
  const size = { width: 300, height: 200 };
  const onSide = createShape({ w: 100, h: 4, rotation: -90 });
  const upright = createShape({ w: 40, h: 40 });
  expect(minimumFrame(size, [onSide, upright])).toEqual({ minWidth: 300, minHeight: 20 });
  // The box of one item turns with it.
  expect(minimumFrame(size, [onSide])).toEqual({ minWidth: 12, minHeight: 200 });
});

test('several items with a text among them only scale evenly', () => {
  expect(scalesEvenlyOnly([createText()])).toBe(false);
  expect(scalesEvenlyOnly([createText(), createShape()])).toBe(true);
});

test('several turned items only scale evenly', () => {
  expect(scalesEvenlyOnly([createShape({ rotation: 30 })])).toBe(false);
  expect(scalesEvenlyOnly([createShape({ rotation: 90 }), createShape()])).toBe(false);
  expect(scalesEvenlyOnly([createShape({ rotation: 30 }), createShape()])).toBe(true);
});
