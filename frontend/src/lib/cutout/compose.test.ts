import { describe, expect, it } from 'vitest';
import { compose, regionOf, type ComposeInput, type Pixels } from './compose.ts';

/** An image whose pixel (x, y) is `pixel(x, y)`. */
function image(width: number, height: number, pixel: (x: number, y: number) => number[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  }
  return { width, height, data };
}

const RED = [255, 0, 0, 255];
const CLEAR = [0, 0, 0, 0];

function input(source: Pixels, patch: Partial<ComposeInput> = {}): ComposeInput {
  return {
    source,
    mask: new Uint8Array(source.width * source.height).fill(255),
    crop: { x: 0, y: 0, w: source.width, h: source.height },
    shape: null,
    shapeRatio: null,
    placement: null,
    size: null,
    trim: false,
    ...patch
  };
}

const alpha = (picture: Pixels, x: number, y: number) =>
  picture.data[(y * picture.width + x) * 4 + 3];

describe('compose', () => {
  it('leaves a see-through image as it is when no tool is used', () => {
    const source = image(7, 5, (x, y) => [x * 30, y * 50, 9, (x * y * 11) % 256]);
    expect(compose(input(source))).toEqual(source);
  });

  it('takes the mask into the transparency', () => {
    const source = image(2, 1, () => RED);
    const picture = compose(input(source, { mask: new Uint8Array([0, 128]) }))!;
    expect([alpha(picture, 0, 0), alpha(picture, 1, 0)]).toEqual([0, 128]);
  });

  it('cuts a round picture with clear corners and a smooth edge', () => {
    const source = image(800, 600, () => RED);
    const picture = compose(
      input(source, {
        shape: { kind: 'ellipse' },
        shapeRatio: 1,
        size: { width: 512, height: 512 }
      })
    )!;
    expect([picture.width, picture.height]).toEqual([512, 512]);
    for (const [x, y] of [
      [0, 0],
      [511, 0],
      [0, 511],
      [511, 511]
    ]) {
      expect(alpha(picture, x!, y!)).toBe(0);
    }
    expect(alpha(picture, 256, 256)).toBe(255);
    const edge = new Set<number>();
    for (let x = 0; x < 256; x++) edge.add(alpha(picture, x, 100)!);
    expect(edge.size).toBeGreaterThan(2);
  });

  it('keeps every pixel of a square', () => {
    const source = image(9, 9, () => RED);
    const picture = compose(input(source, { shape: { kind: 'rect', radius: 0 }, shapeRatio: 1 }));
    expect(picture).toEqual(source);
  });

  it('crops', () => {
    const source = image(4, 4, (x, y) => [x, y, 0, 255]);
    const picture = compose(input(source, { crop: { x: 1, y: 2, w: 2, h: 1 } }))!;
    expect(Array.from(picture.data)).toEqual([1, 2, 0, 255, 2, 2, 0, 255]);
  });

  it('scales without a fringe from clear pixels', () => {
    const source = image(2, 1, (x) => (x === 0 ? RED : [0, 255, 0, 0]));
    const half = compose(input(source, { size: { width: 1, height: 1 } }))!;
    expect(Array.from(half.data)).toEqual([255, 0, 0, 128]);
    const wide = compose(input(source, { size: { width: 8, height: 1 } }))!;
    for (let x = 0; x < 8; x++) {
      if (alpha(wide, x, 0)! > 0) expect(wide.data[x * 4 + 1]).toBe(0);
    }
  });
});

describe('trim', () => {
  it('keeps every pixel that is not fully transparent', () => {
    const faint = [10, 20, 30, 1];
    const source = image(10, 8, (x, y) =>
      (x === 2 && y === 1) || (x === 6 && y === 5) ? faint : CLEAR
    );
    expect(regionOf(input(source, { trim: true }))).toEqual({ x: 2, y: 1, w: 5, h: 5 });
  });

  it('counts what the mask and the shape leave', () => {
    const source = image(10, 10, () => RED);
    const mask = new Uint8Array(100);
    mask[0] = 255;
    mask[55] = 255;
    expect(regionOf(input(source, { mask, trim: true }))).toEqual({ x: 0, y: 0, w: 6, h: 6 });
    // The corner is outside the circle.
    const round = input(source, { mask, shape: { kind: 'ellipse' }, shapeRatio: 1, trim: true });
    expect(regionOf(round)).toEqual({ x: 5, y: 5, w: 1, h: 1 });
  });

  it('says that nothing is left of an empty image', () => {
    const source = image(3, 3, () => CLEAR);
    expect(compose(input(source, { trim: true }))).toBeNull();
    expect(compose(input(source))).toBeNull();
  });
});
