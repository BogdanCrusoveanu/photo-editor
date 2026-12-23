import { describe, expect, test } from 'vitest';
import {
  cornerPoints,
  fromPx,
  movePlacement,
  normalizeAngle,
  placeImage,
  rotatedBounds,
  rotatePoint,
  toItemBox,
  toPx,
  uniteBoxes,
  type Placement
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

/** From 0 to 1, with a fixed seed, so that a failure can be repeated. */
function randoms() {
  let seed = 1;
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

describe('with cover there is never a gap', () => {
  const random = randoms();
  const between = (min: number, max: number) => min + random() * (max - min);
  /** Small and large values equally often. */
  const length = (min: number, max: number) => min * (max / min) ** random();
  /** The ends as often as what is between them. */
  const pan = () => (random() < 0.5 ? Math.sign(between(-1, 1)) : between(-1, 1));

  const expectNoGap = (w: number, h: number, imgW: number, imgH: number, placement: Placement) => {
    const box = placeImage(w, h, imgW, imgH, placement);
    const gap = Math.max(box.x, box.y, w - (box.x + box.w), h - (box.y + box.h));
    // What rounding makes of sizes up to 8000 px.
    expect(gap, JSON.stringify({ w, h, imgW, imgH, placement })).toBeLessThan(1e-6);
  };

  test('for any frame, photo, zoom and pan', () => {
    for (let n = 0; n < 5000; n++) {
      expectNoGap(length(4, 8000), length(4, 8000), length(1, 12000), length(1, 12000), {
        fit: 'cover',
        zoom: between(1, 10),
        panX: pan(),
        panY: pan()
      });
    }
  });

  test('after any moves and zooms, and when the frame is resized in between', () => {
    for (let n = 0; n < 300; n++) {
      const photo = { width: length(1, 12000), height: length(1, 12000) };
      let placement: Placement = { fit: 'cover', zoom: 1, panX: 0, panY: 0 };
      for (let step = 0; step < 20; step++) {
        const w = length(4, 8000);
        const h = length(4, 8000);
        expectNoGap(w, h, photo.width, photo.height, placement);
        const point = () => ({ x: between(-w, 2 * w), y: between(-h, 2 * h) });
        const change = { scale: length(0.1, 10), from: point(), to: point() };
        placement = movePlacement(w, h, photo, placement, change);
        expectNoGap(w, h, photo.width, photo.height, placement);
        for (const value of [placement.panX, placement.panY]) {
          expect(Math.abs(value)).toBeLessThanOrEqual(1);
        }
        expect(placement.zoom).toBeGreaterThanOrEqual(1);
        expect(placement.zoom).toBeLessThanOrEqual(10);
      }
    }
  });
});

describe('movePlacement', () => {
  const photo = { width: 400, height: 200 };
  const placement: Placement = { fit: 'cover', zoom: 2, panX: 0.2, panY: -0.4 };
  const box = (at: Placement) => placeImage(200, 200, 400, 200, at);

  test('moves the photo by as much as the pointer, and stops at its edge', () => {
    const from = { x: 50, y: 50 };
    const moved = movePlacement(200, 200, photo, placement, { from, to: { x: 80, y: 40 } });
    expect(box(moved).x).toBeCloseTo(box(placement).x + 30, 3);
    expect(box(moved).y).toBeCloseTo(box(placement).y - 10, 3);
    const far = movePlacement(200, 200, photo, placement, { from, to: { x: 5000, y: -5000 } });
    expect(far).toEqual({ ...placement, panX: 1, panY: -1 });
  });

  test('zooms around a point, or around the middle', () => {
    for (const from of [undefined, { x: 120, y: 90 }]) {
      const { x, y } = from ?? { x: 100, y: 100 };
      const zoomed = movePlacement(200, 200, photo, placement, { scale: 1.5, from });
      const [was, is] = [box(placement), box(zoomed)];
      expect(zoomed.zoom).toBe(3);
      expect((x - is.x) / is.w).toBeCloseTo((x - was.x) / was.w, 5);
      expect((y - is.y) / is.h).toBeCloseTo((y - was.y) / was.h, 5);
    }
  });

  test('keeps the zoom from 1 to 10', () => {
    const zoom = (scale: number) => movePlacement(200, 200, photo, placement, { scale }).zoom;
    expect([zoom(0.01), zoom(100)]).toEqual([1, 10]);
  });

  test('leaves the pan alone where there is no room to move', () => {
    const still: Placement = { fit: 'cover', zoom: 1, panX: 0, panY: 0.3 };
    const change = { from: { x: 0, y: 0 }, to: { x: 40, y: 40 } };
    expect(movePlacement(200, 200, photo, still, change)).toEqual({ ...still, panX: 0.4 });
  });

  test('with contain the photo stays inside the frame', () => {
    const small: Placement = { fit: 'contain', zoom: 1, panX: 0, panY: 0 };
    const change = { from: { x: 0, y: 0 }, to: { x: 25, y: 25 } };
    const moved = movePlacement(200, 200, photo, small, change);
    expect(box(moved)).toEqual({ x: 0, y: 75, w: 200, h: 100 });
  });

  test('changes nothing when nothing moves', () => {
    const from = { x: 13, y: 77 };
    expect(movePlacement(200, 200, photo, placement, { from, to: from })).toEqual(placement);
  });
});

test('finds a point in the box of a turned and flipped item', () => {
  const item = { x: 100, y: 100, w: 40, h: 20, rotation: 90, flipX: false, flipY: false };
  // The top left corner of the item is at the top right on screen.
  const point = { x: 110, y: 80 };
  const at = (more: object) => {
    const { x, y } = toItemBox({ ...item, ...more }, point);
    return [Math.round(x) + 0, Math.round(y) + 0];
  };
  expect(at({})).toEqual([0, 0]);
  expect(at({ flipX: true })).toEqual([40, 0]);
  expect(at({ flipY: true })).toEqual([0, 20]);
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
