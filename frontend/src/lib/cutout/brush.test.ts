import { describe, expect, it } from 'vitest';
import type { Box } from './boxes.ts';
import { nextSize, Stroke, strokeMask, type Brush, type Mask } from './brush.ts';
import { markRemoved } from './compose.ts';
import { cleanFringe, refine } from './edges.ts';
import { CutoutSession } from './session.svelte.ts';

const mask = (width: number, height: number, keep = 255): Mask => ({
  width,
  height,
  data: new Uint8Array(width * height).fill(keep)
});
const hard = (size: number, mode: Brush['mode'] = 'erase'): Brush => ({
  size,
  hardness: 100,
  mode
});
const at = (m: Mask, x: number, y: number) => m.data[y * m.width + x];

/** The smallest box around the pixels that differ. */
function difference(a: Uint8Array, b: Uint8Array, width: number): Box | null {
  const xs: number[] = [];
  const ys: number[] = [];
  a.forEach((value, i) => {
    if (value === b[i]) return;
    xs.push(i % width);
    ys.push(Math.floor(i / width));
  });
  if (!xs.length) return null;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 };
}

describe('strokeMask', () => {
  it('leaves no gaps in a fast stroke', () => {
    const m = mask(300, 200);
    strokeMask(m, [{ x: 10, y: 10 }, { x: 290, y: 190 }], hard(6)); // prettier-ignore
    for (let x = 10; x < 290; x++) {
      expect(at(m, x, Math.floor(10 + ((x + 0.5 - 10) * 180) / 280))).toBe(0);
    }
    expect(at(m, 280, 20)).toBe(255);
  });

  it('erases exactly one pixel with the smallest brush, wherever in it the pointer is', () => {
    const m = mask(5, 5);
    expect(strokeMask(m, [{ x: 2.05, y: 3.95 }], hard(1))).toEqual({ x: 2, y: 3, w: 1, h: 1 });
    expect(at(m, 2, 3)).toBe(0);
  });

  it('does not get stronger where one stroke crosses itself, but a second stroke does', () => {
    const soft: Brush = { size: 20, hardness: 0, mode: 'erase' };
    const line = [{ x: 10, y: 20 }, { x: 50, y: 20 }]; // prettier-ignore
    const once = mask(60, 40);
    strokeMask(once, line, soft);
    const often = mask(60, 40);
    const stroke = new Stroke(often, soft);
    for (let i = 0; i < 5; i++) stroke.add(i % 2 ? line.toReversed() : line);
    expect(often.data).toEqual(once.data);
    const edge = at(once, 30, 25)!;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
    strokeMask(once, line, soft);
    expect(at(once, 30, 25)).toBeLessThan(edge);
  });

  it('says exactly what changed, also at the edge of the image', () => {
    const cases: [number, number][] = [
      [0, 0],
      [39, 29],
      [40, 15],
      [-3, 12],
      [20, 15],
      [20, 33]
    ];
    for (const [x, y] of cases) {
      const m = mask(40, 30);
      const before = m.data.slice();
      const box = strokeMask(m, [{ x, y }], hard(12));
      expect(box).not.toBeNull();
      expect(box).toEqual(difference(before, m.data, 40));
    }
    expect(strokeMask(mask(40, 30), [{ x: -50, y: 5 }], hard(12))).toBeNull();
    // Nothing to bring back.
    expect(strokeMask(mask(40, 30), [{ x: 20, y: 15 }], hard(12, 'restore'))).toBeNull();
  });

  it('steps through sizes within the limits', () => {
    expect([nextSize(1, -1), nextSize(1, 1), nextSize(100, 1), nextSize(495, 1)]).toEqual([
      1, 2, 110, 500
    ]);
  });
});

/** A picture with another colour everywhere, and the same one on every run. */
function session(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : (i * 7919) % 251;
  return new CutoutSession({ width, height, data }, 'Test');
}

/** Much faster than `toEqual` on this many bytes. */
const equal = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.length === b.length && i === a.length;
};

describe('painting in a session', () => {
  it('brings back the exact pixels', () => {
    const s = session(60, 40);
    const line = [{ x: 5, y: 5 }, { x: 50, y: 35 }]; // prettier-ignore
    s.startStroke({ size: 14, hardness: 30, mode: 'erase' });
    s.paint(line);
    s.commit();
    expect(s.isCut).toBe(true);
    s.startStroke(hard(30, 'restore'));
    s.paint(line);
    s.commit();
    expect(s.isCut).toBe(false);
    expect(s.untouched).toBe(true);
    expect(s.input.source.data).toEqual(s.source.data);
    expect(s.input.mask.every((keep) => keep === 255)).toBe(true);
  });

  it('makes one step of a stroke, and none when it is cancelled', () => {
    const s = session(60, 40);
    s.startStroke(hard(10));
    s.paint([{ x: 10, y: 10 }]);
    s.paint([{ x: 40, y: 10 }]);
    s.commit();
    const painted = s.mask.slice();
    s.startStroke(hard(10));
    s.paint([{ x: 30, y: 30 }]);
    expect(s.mask).not.toEqual(painted);
    s.cancel();
    // The stroke has ended, so what the pointer still does counts no more.
    s.paint([{ x: 5, y: 35 }]);
    expect(s.mask).toEqual(painted);
    s.undo();
    expect(s.untouched).toBe(true);
    expect(s.canUndo).toBe(false);
    s.redo();
    expect(s.mask).toEqual(painted);
  });

  it('works out only a part again, with the result of doing all of it', () => {
    const s = session(260, 180);
    const { width, height } = s.source;
    let seed = 11;
    const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    const edges = [
      { soft: 0, shift: 0 },
      { soft: 5, shift: -3 },
      { soft: 3, shift: 4 }
    ];
    for (let round = 0; round < 60; round++) {
      if (round % 20 === 0) s.change({ edges: edges[round / 20]! });
      if (next(5) === 0) s.undo();
      else {
        const mode = next(3) ? 'erase' : 'restore';
        s.startStroke({ size: 1 + next(50), hardness: next(101), mode });
        for (let i = 0; i < 3; i++) s.paint([{ x: next(width), y: next(height) }]);
        if (next(6) === 0) s.cancel();
        else if (next(3)) s.commit();
      }
      const { source, mask: refined } = s.input;
      const expected = refine(s.mask, width, height, s.values.edges);
      expect(equal(refined, expected)).toBe(true);
      expect(equal(source.data, cleanFringe(s.source, expected).data)).toBe(true);
      expect(s.isCut).toBe(s.mask.some((keep) => keep < 255));
    }
  });

  it('says where the picture may have changed', () => {
    const s = session(300, 200);
    s.change({ edges: { soft: 4, shift: 2 } });
    s.startStroke({ size: 20, hardness: 50, mode: 'erase' });
    s.paint([{ x: 150, y: 100 }]);
    const before = s.input.source.data.slice();
    s.takeChanged();
    s.paint([{ x: 165, y: 100 }]);
    const { source } = s.input;
    const box = s.takeChanged()!;
    let outside = 0;
    for (let i = 0; i < before.length; i++) {
      const x = Math.floor(i / 4) % 300;
      const y = Math.floor(i / 1200);
      const inside = x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
      if (!inside && before[i] !== source.data[i]) outside++;
    }
    expect(outside).toBe(0);
    expect(s.takeChanged()).toBeNull();
  });
});

it('shows removed parts under 40% red', () => {
  const data = Uint8ClampedArray.from([0, 100, 200, 255, 0, 100, 200, 255]);
  const source = { width: 2, height: 1, data };
  const shown = markRemoved(
    { source, mask: Uint8Array.from([255, 0]) },
    { x: 0, y: 0, w: 2, h: 1 }
  );
  expect([...shown.data]).toEqual([0, 100, 200, 255, 102, 60, 120, 255]);
});
