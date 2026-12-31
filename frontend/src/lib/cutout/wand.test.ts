import { describe, expect, it } from 'vitest';
import type { Pixels } from './compose.ts';
import { compose } from './compose.ts';
import { MagicWand } from './magicWand.svelte.ts';
import { Selector, type WandReply, type WandRequest, type WorkerLike } from './selector.ts';
import { CutoutSession } from './session.svelte.ts';
import { applySelection, cornerSelect, floodSelect, type WandOptions } from './wand.ts';

const COLOURS: Record<string, number[]> = {
  '.': [255, 255, 255, 255],
  ',': [245, 245, 245, 255],
  '+': [128, 128, 128, 255],
  '#': [0, 0, 0, 255],
  r: [220, 30, 30, 255],
  ' ': [0, 0, 0, 0]
};

/** An image from a drawing, one letter per pixel. */
function image(...rows: string[]): Pixels {
  const data = new Uint8ClampedArray(rows.join('').split('').flatMap((c) => COLOURS[c]!)); // prettier-ignore
  return { width: rows[0]!.length, height: rows.length, data };
}

const options = (tolerance: number, contiguous = true): WandOptions => ({ tolerance, contiguous });
const flood = ({ data, width, height }: Pixels, x: number, y: number, o: WandOptions) =>
  floodSelect(data, width, height, x, y, o);
/** `x` for selected, `-` for the soft edge. */
const drawn = (selected: Uint8Array, width: number) =>
  Array.from({ length: selected.length / width }, (_, y) =>
    Array.from(selected.subarray(y * width, (y + 1) * width), (s) =>
      s === 255 ? 'x' : s ? '-' : '.'
    ).join('')
  );

const RING = image('.......', '.#####.', '.#...#.', '.#...#.', '.#...#.', '.#####.', '.......');

describe('floodSelect', () => {
  it('stays outside a ring if only the connected area is wanted, and goes everywhere if not', () => {
    expect(drawn(flood(RING, 0, 0, options(10)).data, 7)).toEqual([
      'xxxxxxx',
      'x.....x',
      'x.....x',
      'x.....x',
      'x.....x',
      'x.....x',
      'xxxxxxx' // prettier-ignore
    ]);
    expect(drawn(flood(RING, 3, 3, options(10)).data, 7)).toEqual([
      '.......',
      '.......',
      '..xxx..',
      '..xxx..',
      '..xxx..',
      '.......',
      '.......' // prettier-ignore
    ]);
    expect(drawn(flood(RING, 0, 0, options(10, false)).data, 7)).toEqual([
      'xxxxxxx',
      'x.....x',
      'x.xxx.x',
      'x.xxx.x',
      'x.xxx.x',
      'x.....x',
      'xxxxxxx' // prettier-ignore
    ]);
  });

  it('does not leak through the diagonal steps of a thin line', () => {
    const outside = ['xxxxxxx', 'xx...xx', 'x.....x', 'x.....x', 'x.....x', 'xx...xx', 'xxxxxxx'];
    for (const inner of ['.', ',']) {
      const rows = ['.......', '..###..', '.#iii#.', '.#iii#.', '.#iii#.', '..###..', '.......'];
      const ring = image(...rows.map((row) => row.replaceAll('i', inner)));
      for (const tolerance of inner === '.' ? [0, 10] : [10]) {
        expect(drawn(flood(ring, 0, 0, options(tolerance)).data, 7)).toEqual(outside);
      }
    }
  });

  it('takes only the very same colour at 0, and every colour at 100', () => {
    const colours = image('..,,', '..r#', '  ##');
    expect(drawn(flood(image('..,,', '..,,'), 0, 0, options(0)).data, 4)).toEqual(['xx..', 'xx..']);
    for (const contiguous of [true, false]) {
      const all = flood(colours, 0, 0, options(100, contiguous));
      expect(all.data.every((s) => s === 255)).toBe(true);
      expect(all.box).toEqual({ x: 0, y: 0, w: 4, h: 3 });
    }
  });

  it('works for a click at the border, and selects nothing outside', () => {
    for (const [x, y] of [
      [0, 0],
      [6.9, 0],
      [0, 6.9],
      [6.99, 6.99]
    ] as const) {
      // prettier-ignore
      expect(flood(RING, x, y, options(10)).data.filter((s) => s === 255)).toHaveLength(24);
    }
    // Not over the end of a row into the next one.
    const sides = image('#..#.', '#..#.');
    expect(drawn(flood(sides, 4, 0, options(10)).data, 5)).toEqual(['....x', '....x']);
    for (const [x, y] of [
      [-0.1, 0],
      [7, 0],
      [0, 7],
      [NaN, 0]
    ] as const) {
      // prettier-ignore
      expect(flood(RING, x, y, options(100)).box).toBeNull();
    }
  });

  it('selects all of an even image, small or large', () => {
    for (const side of [1, 30, 400]) {
      const data = new Uint8ClampedArray(side * side * 4).fill(200);
      const { data: selected, box } = floodSelect(data, side, side, 0, 0, options(0));
      expect(selected.every((s) => s === 255)).toBe(true);
      expect(box).toEqual({ x: 0, y: 0, w: side, h: side });
    }
  });

  it('makes a pixel between two colours as clear as it has of the first one', () => {
    const { data } = flood(image('..+##', '..+##'), 0, 0, options(10));
    expect(Array.from(data.subarray(0, 5))).toEqual([255, 255, 128, 0, 0]);
    // An even grey area is no edge.
    expect(drawn(flood(image('..++++##'), 0, 0, options(10)).data, 8)).toEqual(['xx......']);
  });
});

describe('cornerSelect', () => {
  const corners = ({ data, width, height }: Pixels, o = options(10)) =>
    cornerSelect(data, width, height, { x: 0, y: 0, w: width, h: height }, o);

  it('starts in all four corners, also if their colours differ a little', () => {
    const split = image('..#,,', '..#,,', '#####', '..#..', '..#..');
    for (const tolerance of [0, 10]) {
      expect(drawn(corners(split, options(tolerance))!.data, 5)).toEqual([
        'xx.xx',
        'xx.xx',
        '.....',
        'xx.xx',
        'xx.xx' // prettier-ignore
      ]);
    }
  });

  it('counts only the part of the area that is in the image', () => {
    const { data, width, height } = RING;
    const select = (x: number) =>
      cornerSelect(data, width, height, { x, y: -5, w: 50, h: 50 }, options(10));
    expect(select(-5)!.data).toEqual(flood(RING, 0, 0, options(10)).data);
    expect(select(7)).toBeNull();
  });

  it('gives nothing if one corner has another colour', () => {
    expect(corners(image('...', '...', '..#'))).toBeNull();
    expect(corners(image('...', '...', '.. '))).toBeNull();
  });
});

describe('applySelection', () => {
  it('leaves no line between two areas that are removed one after the other', () => {
    const picture = image('...+##', '...+##');
    const mask = new Uint8Array(12).fill(255);
    const white = flood(picture, 0, 0, options(10)).data;
    const black = flood(picture, 5, 0, options(10)).data;
    const once = applySelection(mask, white, 6, 2, 'remove');
    expect(once[3]).toBe(127);
    // Twice the same changes nothing.
    expect(applySelection(once, white, 6, 2, 'remove')).toEqual(once);
    expect(applySelection(once, black, 6, 2, 'remove').every((keep) => keep === 0)).toBe(true);
    expect(applySelection(once, white, 6, 2, 'restore')).toEqual(mask);
  });
});

describe('the session', () => {
  it('repeats a click with other selections as one step, until something else is done', () => {
    const picture = image('..,,##', '..,,##');
    const s = new CutoutSession(picture, 'Test');
    const mask = () => drawn(s.mask, 6)[0];
    const click = {};
    s.select(flood(picture, 0, 0, options(10)), 'remove', click);
    expect(mask()).toBe('....xx');
    s.select(flood(picture, 0, 0, options(0)), 'remove', click);
    expect(mask()).toBe('..xxxx');
    s.select(flood(picture, 0, 0, options(100)), 'remove', click);
    s.undo();
    expect(mask()).toBe('xxxxxx');
    expect(s.canUndo).toBe(false);
    expect(s.isCut).toBe(false);
    s.redo();
    expect(mask()).toBe('......');
    expect(s.canReselect(click)).toBe(false);

    const back = {};
    s.select(flood(picture, 5, 0, options(0)), 'restore', back);
    expect(mask()).toBe('....xx');
    expect(s.canReselect(back)).toBe(true);
    s.change({ trim: true });
    expect(s.canReselect(back)).toBe(false);
  });

  it('makes a logo with smooth edges and nothing of the white in them', () => {
    // A black disc on white, drawn with 8 × 8 samples per pixel.
    const side = 64;
    const data = new Uint8ClampedArray(side * side * 4).fill(255);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        let hits = 0;
        for (let k = 0; k < 64; k++) {
          const dx = x + ((k % 8) + 0.5) / 8 - 32;
          const dy = y + (Math.floor(k / 8) + 0.5) / 8 - 32;
          if (dx * dx + dy * dy < 400) hits++;
        }
        data.fill(255 * (1 - hits / 64), (y * side + x) * 4, (y * side + x) * 4 + 3);
      }
    }
    const s = new CutoutSession({ width: side, height: side, data }, 'Logo');
    s.select(floodSelect(data, side, side, 0, 0, options(10)), 'remove', {});
    const result = compose(s.input)!;
    const levels = new Set<number>();
    for (let i = 0; i < side * side; i++) {
      const alpha = result.data[i * 4 + 3]!;
      levels.add(alpha);
      // On a dark background, this is how light the pixel is.
      expect((result.data[i * 4]! * alpha) / 255).toBeLessThan(16);
      // As much of the disc as there was.
      expect(Math.abs(alpha - (255 - data[i * 4]!))).toBeLessThan(40);
    }
    expect(levels.size).toBeGreaterThan(8);
  });
});

/** A worker that answers when it is told to. */
class FakeWorker implements WorkerLike {
  onmessage: Worker['onmessage'] = null;
  onerror: Worker['onerror'] = null;
  requests: WandRequest[] = [];
  constructor(private readonly picture: Pixels) {}
  postMessage(message: unknown) {
    if (!('data' in (message as object))) this.requests.push(message as WandRequest);
  }
  terminate() {}
  async answer(n: number) {
    const { from, options } = this.requests[n]!;
    if ('corners' in from) throw new Error('Not used here');
    const reply: WandReply = { selection: flood(this.picture, from.x, from.y, options) };
    this.onmessage!.call(this as unknown as Worker, { data: reply } as MessageEvent);
    await new Promise((done) => setTimeout(done));
  }
}

describe('MagicWand', () => {
  function setUp() {
    const picture = image('..,,##');
    const worker = new FakeWorker(picture);
    const session = new CutoutSession(picture, 'Test');
    const wand = new MagicWand(session, new Selector(picture, () => worker));
    return { worker, session, wand, mask: () => drawn(session.mask, 6)[0] };
  }

  it('takes the latest request only, and never the ones between', async () => {
    const { worker, session, wand, mask } = setUp();
    void wand.clickAt({ x: 0, y: 0 }, 'remove');
    void wand.setTolerance(50);
    void wand.setTolerance(0);
    await worker.answer(0);
    expect(mask()).toBe('xxxxxx');
    expect(worker.requests).toHaveLength(2);
    await worker.answer(1);
    expect(mask()).toBe('..xxxx');
    expect(wand.busy).toBe(false);
    void wand.setTolerance(20);
    // Only the click before it can be undone, not this.
    expect([wand.busy, wand.pending]).toEqual([true, false]);
    await worker.answer(2);
    expect(mask()).toBe('....xx');
    session.undo();
    expect(session.canUndo).toBe(false);
    // The click was taken back, so the slider only sets the next one.
    void wand.setTolerance(30);
    expect(worker.requests).toHaveLength(3);
  });

  it('drops a click that is cancelled before its answer', async () => {
    const { worker, session, wand, mask } = setUp();
    void wand.clickAt({ x: 0, y: 0 }, 'remove');
    expect(wand.cancel()).toBe(true);
    await worker.answer(0);
    expect(mask()).toBe('xxxxxx');
    expect(session.canUndo).toBe(false);
    expect(wand.cancel()).toBe(false);
  });
});
