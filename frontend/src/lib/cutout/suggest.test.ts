import { describe, expect, it } from 'vitest';
import { pointInShape } from '#lib/doc/shapes.ts';
import type { ShapeSpec } from '#lib/doc/types.ts';
import type { Pixels } from './compose.ts';
import { keepArea, look, suggest } from './suggest.ts';

type Draw = (x: number, y: number) => boolean | number;

/** A mask of 400 × 300 pixels, unless it says otherwise. */
function drawn(inside: Draw, w = 400, h = 300) {
  const mask = Uint8Array.from({ length: w * h }, (_, i) => {
    const keep = inside((i % w) + 0.5, Math.floor(i / w) + 0.5);
    return typeof keep === 'number' ? keep : keep ? 255 : 0;
  });
  return { mask, w, h };
}

const placed =
  (shape: ShapeSpec, x: number, y: number, w: number, h: number): Draw =>
  (px, py) =>
    pointInShape(shape, w, h, px - x, py - y);

const labels = ({ mask, w, h }: ReturnType<typeof drawn>) =>
  suggest(mask, w, h).suggestions.map(({ label }) => label);

const star = { kind: 'star', points: 5, inner: 0.4 } as const;

/** Moves the edge in and out by up to 1 pixel, half a percent of the size, as a mask of a photo has it. */
const rough =
  (inside: (x: number, y: number) => boolean | number): Draw =>
  (x, y) =>
    inside(x + 0.7 * Math.sin(y / 5) + 0.3 * Math.sin(y * 1.3), y + 0.7 * Math.sin(x / 7));

describe('clean shapes', () => {
  const cases: [string, ShapeSpec, number, number][] = [
    ['Circle', { kind: 'ellipse' }, 200, 200],
    ['Oval', { kind: 'ellipse' }, 300, 200],
    ['Rectangle', { kind: 'rect', radius: 0 }, 300, 200],
    ['Rounded', { kind: 'rect', radius: 0.4 }, 300, 200],
    ['Triangle', { kind: 'polygon', sides: 3 }, 220, 200],
    ['Pentagon', { kind: 'polygon', sides: 5 }, 220, 200],
    ['Hexagon', { kind: 'polygon', sides: 6 }, 180, 200],
    ['Octagon', { kind: 'polygon', sides: 8 }, 200, 200],
    ['Star', star, 220, 200],
    ['Heart', { kind: 'heart' }, 200, 200]
  ];

  it.each(cases)('finds a %s, exactly where it is', (label, shape, w, h) => {
    const { mask } = drawn(placed(shape, 40, 50, w, h));
    const { suggestions } = suggest(mask, 400, 300);
    expect(suggestions.map((one) => one.label)).toEqual(['Subject', label]);
    const { box, use } = suggestions[1]!;
    expect(use).toEqual({ kind: 'shape', shape, ratio: label === 'Circle' ? 1 : null });
    for (const [is, was] of [
      [box.x, 40],
      [box.y, 50],
      [box.w, w],
      [box.h, h]
    ] as const) {
      expect(Math.abs(is - was)).toBeLessThanOrEqual(3);
    }
  });

  it.each(cases)('finds a %s with a slightly rough edge', (label, shape, w, h) => {
    expect(labels(drawn(rough(placed(shape, 40, 50, w, h))))[1]).toBe(label);
  });

  it.each([0.2, 0.4, 0.6, 0.8])('finds the corner radius %s', (radius) => {
    const { mask } = drawn(placed({ kind: 'rect', radius }, 40, 50, 200, 200));
    expect(suggest(mask, 400, 300).suggestions[1]!.use).toMatchObject({ shape: { radius } });
  });

  it('gives two circles different names', () => {
    const left = placed({ kind: 'ellipse' }, 20, 50, 160, 160);
    const right = placed({ kind: 'ellipse' }, 220, 50, 140, 140);
    expect(labels(drawn((x, y) => left(x, y) || right(x, y)))).toEqual([
      'Everything',
      'Part 1',
      'Circle',
      'Part 2',
      'Circle 2'
    ]);
  });

  it('ignores holes', () => {
    const coin = placed({ kind: 'ellipse' }, 100, 50, 200, 200);
    const hole = placed({ kind: 'ellipse' }, 170, 120, 50, 60);
    expect(labels(drawn((x, y) => coin(x, y) && !hole(x, y)))).toEqual(['Subject', 'Circle']);
  });

  it('is exact in an image larger than the copy', () => {
    const { mask, w, h } = drawn(placed({ kind: 'ellipse' }, 333, 217, 901, 901), 2000, 1500);
    // A speck beside it that the copy does not show.
    mask[300 * w + 331] = 255;
    const { box } = suggest(mask, w, h).suggestions[1]!;
    expect(Math.abs(box.x - 333)).toBeLessThanOrEqual(2);
    expect(Math.abs(box.w - 901)).toBeLessThanOrEqual(3);
  });

  it('offers only the outline of a blob', () => {
    const blob: Draw = (x, y) => {
      const angle = Math.atan2(y - 150, x - 200);
      const reach = 90 + 30 * Math.sin(3 * angle) + 15 * Math.cos(5 * angle + 1);
      return Math.hypot(x - 200, y - 150) < reach;
    };
    expect(labels(drawn(blob))).toEqual(['Subject']);
  });
});

describe('areas', () => {
  const big = placed(star, 20, 20, 200, 200);
  const small = placed({ kind: 'rect', radius: 0 }, 280, 100, 60, 90);

  it('offers two together and each alone, the larger one first', () => {
    const all = drawn((x, y) => small(x, y) || big(x, y));
    expect(labels(all)).toEqual(['Everything', 'Part 1', 'Star', 'Part 2', 'Rectangle']);
    const analysis = suggest(all.mask, 400, 300);
    const keep = keepArea({ mask: all.mask, analysis }, 400, 300, 2);
    expect(keep).toEqual(drawn(small).mask);
  });

  it('keeps the soft edge of an area with it', () => {
    const soft: Draw = (x, y) =>
      Math.max(0, Math.min(255, Math.round(255 * (60.5 - Math.hypot(x - 80, y - 150)) * 0.2)));
    const { mask } = drawn((x, y) => (small(x, y) ? 255 : soft(x, y)));
    const analysis = suggest(mask, 400, 300);
    expect(keepArea({ mask, analysis }, 400, 300, 1)).toEqual(drawn(soft).mask);
  });

  it('offers no speck, but keeps it with everything', () => {
    const speck: Draw = (x, y) => x > 380 && x < 390 && y > 10 && y < 20;
    const { mask } = drawn((x, y) => small(x, y) || speck(x, y));
    const { suggestions } = suggest(mask, 400, 300);
    expect(suggestions.map(({ label }) => label)).toEqual(['Subject', 'Rectangle']);
    expect(suggestions[0]!.use).toEqual({ kind: 'outline', area: null });
    expect(suggestions[0]!.outline.match(/M/g)).toHaveLength(2);
    // The small preview shows all of it, too.
    const { box } = suggestions[0]!;
    expect(box.x + box.w).toBeGreaterThanOrEqual(390);
    expect(box.y).toBeLessThanOrEqual(10);
  });

  it('allows 30% of the subject to be undecided', () => {
    const undecided = (rows: number) =>
      drawn((x, y) =>
        x > 100 && x < 200 && y > 100 && y < 200 ? (y < 100 + rows ? 150 : 255) : 0
      );
    expect(labels(undecided(28))).not.toEqual([]);
    expect(labels(undecided(32))).toEqual([]);
  });

  it('offers at most five alone', () => {
    const many = drawn((x, y) => y > 100 && y < 200 && x % 50 < 30 && (x + y) % 30 < 25);
    expect(labels(many).filter((label) => label.startsWith('Part')).length).toBeLessThanOrEqual(5);
  });

  it('suggests nothing for an empty, a full, a speckled or an undecided mask', () => {
    expect(labels(drawn(() => false))).toEqual([]);
    expect(labels(drawn(() => true))).toEqual([]);
    expect(labels(drawn((x, y) => x % 40 < 3 && y % 40 < 3))).toEqual([]);
    expect(labels(drawn((x, y) => (big(x, y) ? 150 : 0)))).toEqual([]);
  });
});

describe('look', () => {
  /** Black where `inside`, with the background `r`, `g`, `b`, `a` around it. */
  function image(inside: Draw, background: number[], w = 200, h = 150): Pixels {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const isIn = inside((i % w) + 0.5, Math.floor(i / w) + 0.5);
      data.set(isIn ? [0, 0, 0, 255] : background, i * 4);
    }
    return { width: w, height: h, data };
  }
  const logo = placed(star, 30, 20, 110, 100);

  it('finds a logo on white', () => {
    const found = look(image(logo, [255, 255, 255, 255]))!;
    expect(found.mask).toEqual(drawn(logo, 200, 150).mask);
    expect(found.analysis.suggestions.map(({ label }) => label)).toEqual(['Subject', 'Star']);
  });

  it('uses the transparency there is', () => {
    const found = look(image(logo, [0, 0, 0, 0]))!;
    expect(found.mask).toBeNull();
    expect(found.analysis.suggestions).toHaveLength(2);
  });

  it('knows nothing about corners of different colours', () => {
    const picture = image(logo, [255, 255, 255, 255]);
    picture.data.set([255, 0, 0, 255], 0);
    expect(look(picture)).toBeNull();
  });
});
