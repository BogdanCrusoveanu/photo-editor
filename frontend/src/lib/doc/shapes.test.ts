import { describe, expect, test } from 'vitest';
import { outlinePoints, pointInShape, shapeBounds, tracePath, type PathContext } from './shapes.ts';
import type { ShapeSpec } from './types.ts';

const shapes: [string, ShapeSpec][] = [
  ['rectangle', { kind: 'rect', radius: 0 }],
  ['rounded', { kind: 'rect', radius: 0.3 }],
  ['fully rounded', { kind: 'rect', radius: 1 }],
  ['ellipse', { kind: 'ellipse' }],
  ...Array.from({ length: 10 }, (_, i): [string, ShapeSpec] => [
    `polygon ${i + 3}`,
    { kind: 'polygon', sides: i + 3 }
  ]),
  ...[0.1, 0.5, 0.9].flatMap((inner) =>
    Array.from({ length: 10 }, (_, i): [string, ShapeSpec] => [
      `star ${i + 3}, inner ${inner}`,
      { kind: 'star', points: i + 3, inner }
    ])
  ),
  ['heart', { kind: 'heart' }]
];

/** Records the points that the path passes through. */
function trace(shape: ShapeSpec, w: number, h: number) {
  const points: [number, number][] = [];
  let at: [number, number] = [0, 0];
  const to = (x: number, y: number) => {
    at = [x, y];
    points.push(at);
  };
  let closed = false;
  const ctx: PathContext = {
    moveTo: to,
    lineTo: to,
    bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
      const [x0, y0] = at;
      for (let t = 0.02; t < 1; t += 0.02) {
        const u = 1 - t;
        const mix = (a: number, b: number, c: number, d: number) =>
          u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d;
        points.push([mix(x0, c1x, c2x, x), mix(y0, c1y, c2y, y)]);
      }
      to(x, y);
    },
    ellipse(x, y, rx, ry) {
      for (let i = 0; i < 4; i++) {
        to(x + rx * Math.cos((i * Math.PI) / 2), y + ry * Math.sin((i * Math.PI) / 2));
      }
    },
    // Only right angles: the arc starts and ends `radius` away from the corner.
    arcTo(x1, y1, x2, y2, radius) {
      const towards = (x: number, y: number): [number, number] => {
        const distance = Math.hypot(x - x1, y - y1);
        return [x1 + ((x - x1) / distance) * radius, y1 + ((y - y1) / distance) * radius];
      };
      const start = towards(...at);
      const end = towards(x2, y2);
      to(...start);
      to(...end);
    },
    closePath() {
      closed = true;
    }
  };
  tracePath(ctx, shape, w, h);
  return { points, closed };
}

describe.each(shapes)('%s', (_, shape) => {
  test('touches all four sides of a 300 × 200 box', () => {
    const { points, closed } = trace(shape, 300, 200);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    expect(closed).toBe(true);
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(300);
    expect(Math.min(...ys)).toBeCloseTo(0);
    expect(Math.max(...ys)).toBeCloseTo(200);

    const box = shapeBounds(shape, 300, 200);
    expect([box.x, box.y, box.w, box.h].map(Math.round)).toEqual([0, 0, 300, 200]);
  });

  test('has an outline that is on the edge, between inside and outside', () => {
    const outline = outlinePoints(shape, 300, 200);
    const xs = outline.map(({ x }) => x);
    const ys = outline.map(({ y }) => y);
    const sides = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    expect(sides.map(Math.round)).toEqual([0, 300, 0, 200]);
    // The others are the corners that `pointInShape` itself goes by.
    if (shape.kind !== 'rect' && shape.kind !== 'ellipse') return;
    for (const { x, y } of outline) {
      const at = (t: number) => [150 + (x - 150) * t, 100 + (y - 100) * t] as const;
      expect(pointInShape(shape, 300, 200, ...at(0.99))).toBe(true);
      expect(pointInShape(shape, 300, 200, ...at(1.01))).toBe(false);
    }
  });

  test('has its middle inside and the outside of the box outside', () => {
    // The middle of a heart is inside too: its notch ends at a quarter of the height.
    expect(pointInShape(shape, 300, 200, 150, 100)).toBe(true);
    expect(pointInShape(shape, 300, 200, -1, 100)).toBe(false);
    expect(pointInShape(shape, 300, 200, 150, 201)).toBe(false);
  });
});

describe('pointInShape', () => {
  test.each<[string, ShapeSpec, number, number, boolean]>([
    ['the corner of a rectangle', { kind: 'rect', radius: 0 }, 1, 1, true],
    ['the cut corner of a rounded one', { kind: 'rect', radius: 0.5 }, 1, 1, false],
    ['the edge beside that corner', { kind: 'rect', radius: 0.5 }, 150, 1, true],
    ['the corner beside an ellipse', { kind: 'ellipse' }, 20, 20, false],
    ['beside the tip of a triangle', { kind: 'polygon', sides: 3 }, 20, 20, false],
    ['the foot of a triangle', { kind: 'polygon', sides: 3 }, 20, 195, true],
    ['between two points of a star', { kind: 'star', points: 4, inner: 0.2 }, 40, 30, false],
    ['the notch of a heart', { kind: 'heart' }, 150, 20, false],
    ['a lobe of a heart', { kind: 'heart' }, 75, 20, true],
    ['beside the tip of a heart', { kind: 'heart' }, 20, 190, false]
  ])('%s', (_, shape, x, y, inside) => {
    expect(pointInShape(shape, 300, 200, x, y)).toBe(inside);
  });
});
