import { describe, expect, it } from 'vitest';
import type { Pixels } from './compose.ts';
import { cleanFringe, feather, refine, settle, shiftEdge, smaller } from './edges.ts';

/** A mask drawn as rows of characters: `#` = 255, `.` = 0, `+` = 128. */
function drawn(...rows: string[]) {
  const bytes = [...rows.join('')].map((c) => (c === '#' ? 255 : c === '+' ? 128 : 0));
  return { mask: Uint8Array.from(bytes), width: rows[0]!.length, height: rows.length };
}

const dot = drawn('.....', '.....', '..#..', '.....', '.....');

describe('shiftEdge', () => {
  it('grows what is kept', () => {
    const grown = shiftEdge(dot.mask, 5, 5, 1);
    expect(grown).toEqual(drawn('.....', '.###.', '.###.', '.###.', '.....').mask);
    expect(shiftEdge(dot.mask, 5, 5, 2)).toEqual(new Uint8Array(25).fill(255));
  });

  it('shrinks what is kept, but not from the border of the image', () => {
    const block = drawn('####.', '####.', '####.', '.....');
    expect(shiftEdge(block.mask, 5, 4, -1)).toEqual(drawn('###..', '###..', '.....', '.....').mask);
  });

  it('works with a radius larger than the image and leaves the mask given alone', () => {
    expect(shiftEdge(dot.mask, 5, 5, 10)).toEqual(new Uint8Array(25).fill(255));
    expect(shiftEdge(dot.mask, 5, 5, -10)).toEqual(new Uint8Array(25));
    expect(dot.mask[12]).toBe(255);
  });

  it('agrees with looking at every neighbour', () => {
    const width = 23;
    const mask = Uint8Array.from({ length: width * 3 }, (_, i) => (i * 97) % 256);
    for (const radius of [1, 2, 3, 7]) {
      const expected = mask.map((_, i) => {
        const x = i % width;
        let best = 0;
        for (let ny = 0; ny < 3; ny++) {
          if (Math.abs(ny - Math.floor(i / width)) > radius) continue;
          for (let nx = Math.max(0, x - radius); nx <= Math.min(width - 1, x + radius); nx++) {
            best = Math.max(best, mask[ny * width + nx]!);
          }
        }
        return best;
      });
      expect(shiftEdge(mask, width, 3, radius)).toEqual(expected);
    }
  });
});

describe('feather', () => {
  it('fades a hard edge and keeps the rest', () => {
    const half = drawn('###...', '###...');
    const soft = feather(half.mask, 6, 2, 2);
    expect(Array.from(soft.slice(0, 6))).toEqual([255, 227, 170, 85, 28, 0]);
  });

  it('fades over an odd number of pixels too', () => {
    const half = drawn('#####.....');
    expect(Array.from(feather(half.mask, 10, 1, 1))).toEqual([
      255, 255, 255, 255, 170, 85, 0, 0, 0, 0
    ]);
    const three = feather(half.mask, 10, 1, 3);
    // Three pixels to each side of the edge, and no further.
    expect(Array.from(three, (v) => (v === 255 ? '#' : v === 0 ? '.' : '+')).join('')).toBe(
      '##++++++..'
    );
  });

  it('does nothing to a mask without an edge, or with no softness', () => {
    const full = new Uint8Array(20).fill(255);
    expect(feather(full, 5, 4, 10)).toEqual(full);
    expect(feather(dot.mask, 5, 5, 0)).toEqual(dot.mask);
    expect(refine(dot.mask, 5, 5, { soft: 0, shift: 0 })).toBe(dot.mask);
  });
});

describe('cleanFringe', () => {
  const RED = [200, 0, 0, 255];
  const GREEN = [0, 200, 0, 255];
  const picture = (...pixels: number[][]): Pixels => ({
    width: pixels.length,
    height: 1,
    data: Uint8ClampedArray.from(pixels.flat())
  });

  it('gives half-transparent pixels the colour of the nearest fully kept one', () => {
    const source = picture(RED, GREEN, GREEN, GREEN, GREEN);
    const { mask } = drawn('#++..');
    const cleaned = cleanFringe(source, mask);
    expect(Array.from(cleaned.data)).toEqual([RED, RED, RED, GREEN, GREEN].flat());
    expect(source.data[4]).toBe(0);
  });

  it('takes the closer side, and keeps the transparency of the pixel', () => {
    const blue = [0, 0, 200, 255];
    const source = picture(RED, [1, 1, 1, 100], GREEN, GREEN, blue, GREEN);
    const cleaned = cleanFringe(source, drawn('#+++#.').mask);
    expect(Array.from(cleaned.data)).toEqual(
      [RED, [200, 0, 0, 100], RED, blue, blue, GREEN].flat()
    );
  });

  it('carries colour down and across rows', () => {
    const { mask, width, height } = drawn('#..', '.+.', '..+');
    const data = Uint8ClampedArray.from([RED, ...Array(8).fill(GREEN)].flat());
    const cleaned = cleanFringe({ width, height, data }, mask);
    const expected = [RED, GREEN, GREEN, GREEN, RED, GREEN, GREEN, GREEN, RED];
    expect(Array.from(cleaned.data)).toEqual(expected.flat());
  });

  it('leaves a half-transparent patch far inside the subject', () => {
    const inside = `${'#'.repeat(30)}++${'#'.repeat(30)}.`;
    const source = picture(...[...inside].map((c) => (c === '+' ? GREEN : RED)));
    expect(cleanFringe(source, drawn(inside).mask)).toEqual(source);
  });

  it('leaves pixels that no fully kept one reaches', () => {
    const source = picture(RED, GREEN, GREEN);
    expect(cleanFringe(source, drawn('#.+').mask)).toBe(source);
    expect(cleanFringe(source, drawn('+++').mask)).toBe(source);
  });
});

it('takes nearly kept for kept, and nearly removed for removed', () => {
  const settled = settle(Uint8Array.of(0, 5, 6, 128, 249, 250, 254, 255));
  expect(Array.from(settled)).toEqual([0, 0, 6, 128, 249, 255, 255, 255]);
});

it('keeps what both of two masks keep', () => {
  expect(smaller(drawn('##..+').mask, drawn('#.#++').mask)).toEqual(drawn('#...+').mask);
});
