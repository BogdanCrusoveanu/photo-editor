import { describe, expect, test } from 'vitest';
import { rotatedBounds, type Box } from './geometry.ts';
import { SNAP_DISTANCE, snapMove, snapResize, snapTargets } from './snap.ts';

const design = { width: 1000, height: 1000 };
const box = (x: number, y: number, w = 100, h = 100): Box => ({ x, y, w, h });
const move = (moving: Box, others: Box[] = [], zoom = 1) =>
  snapMove(moving, snapTargets(design, others), SNAP_DISTANCE / zoom);

describe('moving', () => {
  test('edges meet the edges of another item, with a guide as long as both', () => {
    const { dx, dy, guides } = move(box(304, 600), [box(200, 200)]);
    expect([dx, dy]).toEqual([-4, 0]);
    expect(guides).toEqual([{ kind: 'line', axis: 'x', at: 300, from: 200, to: 700 }]);
  });

  test('centres meet, of another item and of the design', () => {
    expect(move(box(223, 600), [box(200, 200, 140, 100)])).toMatchObject({ dx: -3, dy: 0 });
    expect(move(box(447, 455))).toMatchObject({ dx: 3, dy: -5 });
  });

  test('edges meet those of the design, and nothing out of reach', () => {
    expect(move(box(5, 896))).toMatchObject({ dx: -5, dy: 4 });
    expect(move(box(7, 620))).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  test('the nearest wins, and the centre of the design wins a tie', () => {
    expect(move(box(204, 620), [box(206, 100), box(203, 300)]).dx).toBe(-1);
    // The centre of the box is 3 from the design's, and its left edge 3 from the item's.
    const tie = move(box(447, 620), [box(444, 100, 300, 100)]);
    expect(tie.dx).toBe(3);
    expect(tie.guides).toEqual([{ kind: 'line', axis: 'x', at: 500, from: 0, to: 1000 }]);
  });

  test('an axis that may not change stays', () => {
    const targets = snapTargets(design, []);
    expect(snapMove(box(4, 4), targets, 6, { x: true, y: false })).toMatchObject({ dx: -4, dy: 0 });
  });

  test.each([
    [0.25, 23, true],
    [0.25, 25, false],
    [4, 1.4, true],
    [4, 1.6, false]
  ])('at zoom %f an edge %f px away snaps: %s', (zoom, away, snaps) => {
    const { dx } = move(box(300 + away, 620), [box(200, 100)], zoom);
    expect(dx).toBeCloseTo(snaps ? -away : 0);
  });

  test('a turned item takes part with its bounding box', () => {
    const turned = rotatedBounds({ x: 200, y: 200, w: 100, h: 100, rotation: 45 });
    const { dx } = move(box(turned.x + turned.w + 2, 620), [turned]);
    expect(dx).toBeCloseTo(-2);
  });
});

describe('equal gaps', () => {
  const row = [box(100, 620), box(230, 620)];
  const gaps = (result: ReturnType<typeof move>) =>
    result.guides
      .filter((guide) => guide.kind === 'gap')
      .map(({ axis, from, to }) => [axis, from, to]);

  test('after two neighbours, with both gaps shown', () => {
    const result = move(box(363, 640), row);
    expect(result.dx).toBe(-3);
    expect(gaps(result)).toEqual([
      ['x', 200, 230],
      ['x', 330, 360]
    ]);
  });

  test('before them', () => {
    const after = [box(600, 620), box(730, 620)];
    const result = move(box(468, 640), after);
    expect(result.dx).toBe(2);
    expect(gaps(result)).toEqual([
      ['x', 570, 600],
      ['x', 700, 730]
    ]);
  });

  test('between two, also from top to bottom', () => {
    const column = [box(620, 100), box(620, 400)];
    const result = move(box(640, 246), column);
    expect(result.dy).toBe(4);
    expect(gaps(result)).toEqual([
      ['y', 200, 250],
      ['y', 350, 400]
    ]);
  });

  test('only with what is beside the box, and where there is room', () => {
    expect(move(box(363, 800), row).dx).toBe(0);
    expect(gaps(move(box(363, 640), [...row, box(400, 620)]))).toEqual([]);
  });

  test('not with a row that the snap on the other axis leaves', () => {
    // It is 4 px into the row, and snaps down to just below it.
    const result = move(box(363, 716), row);
    expect([result.dx, result.dy]).toEqual([0, 4]);
    expect(gaps(result)).toEqual([]);
  });
});

describe('resizing', () => {
  const targets = snapTargets(design, [box(300, 300)]);
  const frame = { x: 100, y: 100, width: 197, height: 150, rotation: 0 };
  const drag = { anchor: 'middle-right', centred: false, even: false };

  test('only the dragged edge snaps', () => {
    const { frame: next, guides } = snapResize(frame, drag, targets, 6);
    expect(next).toEqual({ ...frame, width: 200 });
    expect(guides).toEqual([{ kind: 'line', axis: 'x', at: 300, from: 100, to: 400 }]);
    const left = snapResize({ ...frame, x: 3 }, { ...drag, anchor: 'middle-left' }, targets, 6);
    expect(left.frame).toEqual({ ...frame, x: 0, width: 200 });
  });

  test('from the centre the other edge gives as much', () => {
    const { frame: next } = snapResize(frame, { ...drag, centred: true }, targets, 6);
    expect(next).toEqual({ ...frame, x: 97, width: 203 });
  });

  test('a corner that keeps the ratio follows the nearer edge', () => {
    const square = { ...frame, width: 198, height: 198 };
    const corner = { anchor: 'bottom-right', centred: false, even: true };
    const { frame: next } = snapResize(square, corner, targets, 6);
    expect(next.width).toBeCloseTo(200);
    expect(next.height).toBeCloseTo(200);
  });

  test('a half turn and a turn back by a quarter', () => {
    // Its own right side is on the left.
    const half = { x: 500, y: 300, width: 197, height: 150, rotation: Math.PI };
    const flipped = snapResize(half, drag, targets, 6).frame;
    expect(flipped.width).toBeCloseTo(200);
    expect(flipped.x).toBeCloseTo(500);
    // Its own right side points up.
    const back = { x: 100, y: 603, width: 200, height: 100, rotation: -Math.PI / 2 };
    const turned = snapResize(back, drag, targets, 6).frame;
    expect(turned.width).toBeCloseTo(203);
    expect(turned.y).toBeCloseTo(603);
  });

  test('a corner of a box that is not square keeps its ratio', () => {
    const wide = { ...frame, width: 198, height: 99 };
    const corner = { anchor: 'bottom-right', centred: false, even: true };
    const { frame: next } = snapResize(wide, corner, targets, 6);
    expect(next.width).toBeCloseTo(200);
    expect(next.height).toBeCloseTo(100);
  });

  test('a quarter turn snaps the edge where it now is, another angle does not', () => {
    // Its own right side points down, so it is the bottom of what is seen.
    const turned = { x: 250, y: 100, width: 197, height: 100, rotation: Math.PI / 2 };
    const { frame: next } = snapResize(turned, drag, targets, 6);
    expect(next.width).toBeCloseTo(200);
    expect(next.x).toBeCloseTo(250);
    expect(snapResize({ ...frame, rotation: 0.3 }, drag, targets, 6).guides).toEqual([]);
  });
});

test('300 items take far less than a frame', () => {
  const others = Array.from({ length: 300 }, (_, i) =>
    box((i % 20) * 50, Math.floor(i / 20) * 60, 30, 30)
  );
  const targets = snapTargets(design, others);
  const start = performance.now();
  for (let i = 0; i < 50; i++) snapMove(box(i * 7, 400), targets, 6);
  // 2 ms each is the aim. Generous, for a slow or busy machine.
  expect((performance.now() - start) / 50).toBeLessThan(20);
});
