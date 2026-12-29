import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { paintWithShadow } from './shadow.ts';

/** A canvas whose context keeps its transform and writes down what is drawn on it. */
function fakeCanvas(width = 0, height = 0, alpha = 1) {
  const draws: { args: number[]; blur: number; offset: number[] }[] = [];
  let matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const canvas = { width, height, getContext: () => ctx };
  const ctx = {
    canvas,
    globalAlpha: alpha,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    getTransform: () => matrix,
    setTransform(a: number | typeof matrix, b = 0, c = 0, d = 0, e = 0, f = 0) {
      matrix = typeof a === 'number' ? { a, b, c, d, e, f } : a;
    },
    clearRect() {},
    save() {},
    restore() {},
    drawImage(_: unknown, ...args: number[]) {
      draws.push({ args, blur: ctx.shadowBlur, offset: [ctx.shadowOffsetX, ctx.shadowOffsetY] });
    }
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, draws };
}

const shadow = { x: 10, y: 20, blur: 8, color: '#000000' };
let made: ReturnType<typeof fakeCanvas>[] = [];

beforeEach(() => {
  made = [];
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = fakeCanvas();
      made.push(canvas);
      return canvas.ctx.canvas;
    }
  });
});
afterEach(() => void vi.unstubAllGlobals());

describe('paintWithShadow', () => {
  test.each([0.25, 2])('scales offset and blur with a zoom of %d', (zoom) => {
    const { ctx, draws } = fakeCanvas(1000, 1000);
    ctx.setTransform(zoom, 0, 0, zoom, 100, 100);
    paintWithShadow(ctx, shadow, 100, 100, () => {});
    const [{ blur, offset, args }] = draws as [(typeof draws)[number]];
    expect(blur).toBe(8 * zoom);
    // Where the shadow lands, seen from where the item is: the far place cancels out.
    expect(args[4]! + offset[0]! - 100).toBe(10 * zoom);
    expect(offset[1]).toBe(20 * zoom);
  });

  test('takes the whole tail of the blur of an item beside the canvas', () => {
    const { ctx, draws } = fakeCanvas(1000, 1000);
    ctx.setTransform(1, 0, 0, 1, -200, 0);
    paintWithShadow(ctx, { ...shadow, x: 100 }, 200, 200, () => {});
    // From -100 - 1.5 × 8 to the right edge of the item.
    expect(draws[0]!.args.slice(0, 4)).toEqual([0, 0, 112, 200]);
  });

  test('paints a see-through item and its shadow apart, on no more than they cover', () => {
    const { ctx, draws } = fakeCanvas(8000, 8000, 0.5);
    ctx.setTransform(1, 0, 0, 1, 1000, 1000);
    paintWithShadow(ctx, shadow, 100, 100, () => {});
    expect(draws).toHaveLength(1);
    // 998 to 1122 across, as the tail reaches past the left edge, and 1000 to 1132 down.
    expect(draws[0]!.args).toEqual([0, 0, 124, 132, 998, 1000, 124, 132]);
  });

  test('paints nothing of an item that is nowhere near', () => {
    const { ctx, draws } = fakeCanvas(100, 100, 0.5);
    ctx.setTransform(1, 0, 0, 1, 5000, 5000);
    paintWithShadow(ctx, shadow, 100, 100, () => {});
    expect(draws).toHaveLength(0);
  });
});
