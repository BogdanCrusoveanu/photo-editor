import { describe, expect, test } from 'vitest';
import {
  cornerPoints,
  fromPx,
  normalizeAngle,
  placeImage,
  rotatedBounds,
  rotatePoint,
  toPx,
  uniteBoxes
} from './geometry.ts';

describe('placeImage', () => {
  // The table in `document-model.md`: frame 200 × 200, image 400 × 200.
  test.each([
    ['cover', 1, 0, 0, 400, 200, -100, 0],
    ['cover', 1, 1, 0, 400, 200, 0, 0],
    ['cover', 2, 0, -1, 800, 400, -300, -200],
    ['contain', 1, 0, 0, 200, 100, 0, 50]
  ] as const)('%s, zoom %d, pan %d %d', (fit, zoom, panX, panY, w, h, x, y) => {
    expect(placeImage(200, 200, 400, 200, { fit, zoom, panX, panY })).toEqual({ x, y, w, h });
  });
});

describe('rotation', () => {
  test('turns clockwise on screen', () => {
    const p = rotatePoint({ x: 2, y: 1 }, { x: 1, y: 1 }, 90);
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(2);
  });

  test('gives the corners in order', () => {
    const corners = cornerPoints({ x: 100, y: 100, w: 40, h: 20, rotation: 90 });
    expect(corners.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([
      [110, 80],
      [110, 120],
      [90, 120],
      [90, 80]
    ]);
  });

  test('gives the box around a turned box', () => {
    const box = rotatedBounds({ x: 0, y: 0, w: 100, h: 100, rotation: 45 });
    const diagonal = 100 * Math.SQRT2;
    expect(box.x).toBeCloseTo(-diagonal / 2);
    expect(box.y).toBeCloseTo(-diagonal / 2);
    expect(box.w).toBeCloseTo(diagonal);
    expect(box.h).toBeCloseTo(diagonal);
  });

  test.each([
    [0, 0],
    [180, 180],
    [-180, 180],
    [181, -179],
    [-181, 179],
    [720, 0],
    [-450, -90],
    [0.1, 0.1]
  ])('normalises %d to %d', (angle, expected) => {
    expect(normalizeAngle(angle)).toBe(expected);
  });
});

test('unites boxes', () => {
  expect(uniteBoxes([])).toBeNull();
  expect(
    uniteBoxes([
      { x: 0, y: 5, w: 10, h: 10 },
      { x: -5, y: 8, w: 2, h: 20 }
    ])
  ).toEqual({ x: -5, y: 5, w: 15, h: 23 });
});

describe('units', () => {
  test.each([
    [5, 'cm', 590.551],
    [50, 'mm', 590.551],
    [2, 'inch', 600],
    [7, 'px', 7]
  ] as const)('%d %s at 300 DPI', (value, unit, px) => {
    expect(toPx(value, unit, 300)).toBeCloseTo(px, 3);
    expect(fromPx(toPx(value, unit, 300), unit, 300)).toBeCloseTo(value);
  });
});
