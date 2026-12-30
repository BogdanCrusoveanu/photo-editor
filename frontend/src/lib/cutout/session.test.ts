import { describe, expect, it } from 'vitest';
import { History } from './history.ts';
import { CutoutSession, lockedSize, type Values } from './session.svelte.ts';

function session(width = 40, height = 30) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  return new CutoutSession({ width, height, data }, 'Test');
}

/** The same numbers on every run. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
}

const state = (s: CutoutSession) => ({ values: s.values, mask: Array.from(s.mask) });

describe('CutoutSession', () => {
  it('undoes 50 random operations one by one, back to the start, and redoes them', () => {
    const s = session();
    const next = random(7);
    const box = () => {
      const x = next(30);
      const y = next(20);
      return { x, y, w: 1 + next(40 - x), h: 1 + next(30 - y) };
    };
    const operations: (() => void)[] = [
      () => s.change({ crop: box() }),
      () => s.change({ shape: { kind: 'star', points: 3 + next(9), inner: 0.5 } }),
      () => s.change({ shape: null }),
      () => s.change({ placement: box() }),
      () =>
        s.change({ output: { width: 1 + next(500), height: 1 + next(500), ratioLocked: false } }),
      () => s.change({ trim: !s.values.trim }),
      () => {
        const area = box();
        s.changeMask(
          area,
          Uint8Array.from({ length: area.w * area.h }, () => next(256))
        );
      }
    ];

    const states = [state(s)];
    while (states.length <= 50) {
      operations[next(operations.length)]!();
      // One that changed nothing is no step.
      if (JSON.stringify(state(s)) !== JSON.stringify(states.at(-1))) states.push(state(s));
    }

    for (let i = states.length - 2; i >= 0; i--) {
      s.undo();
      expect(state(s)).toEqual(states[i]);
    }
    expect(s.canUndo).toBe(false);
    expect(s.untouched).toBe(true);
    for (const later of states.slice(1)) {
      s.redo();
      expect(state(s)).toEqual(later);
    }
  });

  it('makes one step of a change that is previewed, and none when it is cancelled', () => {
    const s = session();
    const crop = (w: number) => ({ crop: { x: 0, y: 0, w, h: 10 } }) satisfies Partial<Values>;
    s.preview(crop(20));
    s.preview(crop(10));
    s.commit();
    s.preview(crop(5));
    s.cancel();
    expect(s.values.crop.w).toBe(10);
    s.undo();
    expect(s.values.crop.w).toBe(40);
    expect(s.canUndo).toBe(false);
  });

  it('keeps a locked size in proportion to what is cut out', () => {
    const s = session();
    s.change({ output: { width: 400, height: 300, ratioLocked: true } });
    s.change({ shape: { kind: 'ellipse' }, shapeRatio: 1 });
    expect(s.values.output).toEqual({ width: 400, height: 400, ratioLocked: true });
    s.undo();
    expect(s.values.output.height).toBe(300);
  });

  it('keeps both sides of a locked size within the limit', () => {
    expect(lockedSize({ width: 100, height: 400 }, 'width', 8000)).toEqual({
      width: 2048,
      height: 8192
    });
  });
});

describe('History', () => {
  const mask = (bytes: number) => ({
    kind: 'mask' as const,
    box: { x: 0, y: 0, w: bytes, h: 1 },
    before: new Uint8Array(bytes),
    after: new Uint8Array(bytes)
  });

  it('keeps only so many steps and bytes', () => {
    const count = (history: History<null>) => {
      let steps = 0;
      while (history.undo()) steps++;
      return steps;
    };
    const many = new History<null>(100);
    for (let i = 0; i < 120; i++) many.push({ kind: 'values', before: null, after: null });
    expect(count(many)).toBe(100);
    const large = new History<null>(100, 50);
    for (let i = 0; i < 5; i++) large.push(mask(10));
    expect(count(large)).toBe(2);
  });
});
