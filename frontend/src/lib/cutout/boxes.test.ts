import { describe, expect, it } from 'vitest';
import { centred, dragBox, inside } from './boxes.ts';

const bounds = { x: 0, y: 0, w: 100, h: 80 };
const box = { x: 20, y: 20, w: 40, h: 40 };

describe('boxes', () => {
  it('centres the largest box of a ratio', () => {
    expect(centred(bounds, 1)).toEqual({ x: 10, y: 0, w: 80, h: 80 });
    expect(centred(bounds, null)).toBe(bounds);
  });

  it('moves a box back inside, keeping its ratio if it must shrink', () => {
    expect(inside({ x: 90, y: -5, w: 20, h: 20 }, bounds)).toEqual({ x: 80, y: 0, w: 20, h: 20 });
    expect(inside({ x: 0, y: 0, w: 200, h: 200 }, bounds, 1)).toEqual({ x: 0, y: 0, w: 80, h: 80 });
  });

  it('drags the whole box no further than the edges', () => {
    expect(dragBox(box, { x: 0, y: 0 }, 500, -500, bounds)).toEqual({ ...box, x: 60, y: 0 });
  });

  it('drags a corner and an edge', () => {
    expect(dragBox(box, { x: -1, y: -1 }, -10, 5, bounds)).toEqual({ x: 10, y: 25, w: 50, h: 35 });
    expect(dragBox(box, { x: 1, y: 0 }, 500, 500, bounds)).toEqual({ x: 20, y: 20, w: 80, h: 40 });
  });

  it('does not grow when a ratio-locked box is dragged past the opposite edge', () => {
    const past = dragBox(box, { x: 1, y: 1 }, -10, -60, bounds, 1);
    expect(past).toEqual({ x: 20, y: 20, w: 30, h: 30 });
    for (const [handle, dx, dy] of [
      [{ x: 1, y: 0 }, -100, 0],
      [{ x: 0, y: -1 }, 0, 100],
      [{ x: -1, y: -1 }, 100, 100]
    ] as const) {
      const small = dragBox(box, handle, dx, dy, bounds, 1);
      expect([small.w, small.h]).toEqual([1, 1]);
    }
  });

  it('keeps a ratio within the bounds', () => {
    expect(dragBox(box, { x: 1, y: 1 }, 500, 0, bounds, 1)).toEqual({
      x: 20,
      y: 20,
      w: 60,
      h: 60
    });
    const wider = dragBox(box, { x: 1, y: 0 }, 10, 0, bounds, 1);
    expect(wider).toEqual({ x: 20, y: 15, w: 50, h: 50 });
  });
});
