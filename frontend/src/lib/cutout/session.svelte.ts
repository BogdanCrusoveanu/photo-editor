// One image in the PNG creator: its pixels, what the tools say about it, and undo.

import type { ShapeSpec } from '#lib/doc/types.ts';
import { inside, type Box } from './boxes.ts';
import { regionOf, type ComposeInput, type Pixels, type Size } from './compose.ts';
import { History, type Step } from './history.ts';

/** The longest side of an image. A larger one is scaled down when it is opened. */
export const MAX_SOURCE_SIDE = 4096;
/** The longest side of the picture that comes out. */
export const MAX_OUTPUT_SIDE = 8192;

export type Output = {
  /** Both `null` while the picture keeps the size of what is cut out. */
  width: number | null;
  height: number | null;
  ratioLocked: boolean;
};

/** What undo brings back, next to the mask. Never changed in place. */
export type Values = {
  crop: Box;
  shape: ShapeSpec | null;
  shapeRatio: number | null;
  placement: Box | null;
  output: Output;
  trim: boolean;
};

/** Behind the preview only, never part of the picture. */
export type Background = { kind: 'checkerboard' | 'white' | 'black' | 'colour'; colour: string };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const clampSide = (side: number) => Math.min(MAX_OUTPUT_SIDE, Math.max(1, Math.round(side)));

/** The given side, and the other one in proportion, both within the limits. */
export function lockedSize(region: Size, side: 'width' | 'height', length: number): Size {
  const other = side === 'width' ? 'height' : 'width';
  const perPixel = region[other] / region[side];
  const given = Math.min(clampSide(length), Math.max(1, Math.floor(MAX_OUTPUT_SIDE / perPixel)));
  const size = { width: 0, height: 0 };
  size[side] = given;
  size[other] = clampSide(given * perPixel);
  return size;
}

export class CutoutSession {
  readonly source: Pixels;
  /** One byte per pixel, 255 = keep. Change it with `changeMask` only. */
  readonly mask: Uint8Array;
  #maskVersion = $state(0);
  #values: Values = $state.raw() as Values;
  background = $state.raw<Background>({ kind: 'checkerboard', colour: '#3b82f6' });
  name = $state('');
  #history = new History<Values>();
  /** Another number after every change of the history, which is not reactive itself. */
  #steps = $state(0);
  /** The values before a change that is still going on, such as a drag. */
  #before: Values | null = null;
  readonly #start: Values;
  /** The sizes worked out last: trimming looks at every pixel. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, nothing is drawn from it
  #regions = new Map<string, Size | null>();

  constructor(source: Pixels, name: string) {
    this.source = source;
    this.name = name;
    this.mask = new Uint8Array(source.width * source.height).fill(255);
    this.#start = {
      crop: { x: 0, y: 0, w: source.width, h: source.height },
      shape: null,
      shapeRatio: null,
      placement: null,
      output: { width: null, height: null, ratioLocked: true },
      trim: false
    };
    this.#values = this.#start;
  }

  get values() {
    return this.#values;
  }

  /** Changes whenever the mask does. */
  get maskVersion() {
    return this.#maskVersion;
  }

  get input(): ComposeInput {
    // Read, so that what is derived from the input follows the mask.
    void this.#maskVersion;
    const { output, ...values } = this.#values;
    const { width, height } = output;
    const size = width === null || height === null ? null : { width, height };
    return { source: this.source, mask: this.mask, size, ...values };
  }

  /** Whether the picture is the image as it was opened. */
  get untouched() {
    void this.#maskVersion;
    const { output, ...values } = this.#values;
    const { output: startOutput, ...start } = this.#start;
    return (
      same(values, start) &&
      output.width === startOutput.width &&
      output.height === startOutput.height &&
      this.mask.every((keep) => keep === 255)
    );
  }

  get canUndo() {
    void this.#steps;
    return this.#history.canUndo || this.#before !== null;
  }

  get canRedo() {
    void this.#steps;
    return this.#history.canRedo;
  }

  /** Shows a change that is not finished. `commit` makes it one step, `cancel` takes it back. */
  preview(patch: Partial<Values>) {
    this.#before ??= this.#values;
    this.#values = this.#settle(this.#before, { ...this.#values, ...patch }, 'output' in patch);
    this.#steps++;
  }

  commit() {
    const before = this.#before;
    this.#before = null;
    if (!before || same(before, this.#values)) return;
    this.#history.push({ kind: 'values', before, after: this.#values });
    this.#steps++;
  }

  cancel() {
    if (!this.#before) return;
    this.#values = this.#before;
    this.#before = null;
    this.#steps++;
  }

  /** A change in one step. */
  change(patch: Partial<Values>) {
    this.commit();
    this.preview(patch);
    this.commit();
  }

  /** Sets the mask inside `box` to `after`, one byte per pixel of the box. */
  changeMask(box: Box, after: Uint8Array) {
    this.commit();
    const area = inside(box, this.#start.crop);
    if (!same(area, box) || after.length !== box.w * box.h) {
      throw new RangeError('The mask change does not fit the image.');
    }
    const before = new Uint8Array(after.length);
    for (let y = 0; y < box.h; y++) {
      const start = (box.y + y) * this.source.width + box.x;
      before.set(this.mask.subarray(start, start + box.w), y * box.w);
    }
    if (before.every((keep, i) => keep === after[i])) return;
    this.#write(box, after);
    this.#history.push({ kind: 'mask', box, before, after: after.slice() });
    this.#steps++;
  }

  undo() {
    this.commit();
    this.#apply(this.#history.undo(), 'before');
  }

  redo() {
    this.commit();
    this.#apply(this.#history.redo(), 'after');
  }

  #apply(step: Step<Values> | undefined, side: 'before' | 'after') {
    if (!step) return;
    if (step.kind === 'values') this.#values = step[side];
    else this.#write(step.box, step[side]);
    this.#steps++;
  }

  #write(box: Box, bytes: Uint8Array) {
    for (let y = 0; y < box.h; y++) {
      const start = (box.y + y) * this.source.width + box.x;
      this.mask.set(bytes.subarray(y * box.w, (y + 1) * box.w), start);
    }
    this.#maskVersion++;
  }

  /**
   * A size that keeps its proportions follows what is cut out: when those change, the longer side
   * stays and the other one is worked out again.
   */
  #settle(before: Values, next: Values, sized: boolean): Values {
    const { width, height, ratioLocked } = before.output;
    if (sized || !ratioLocked || width === null || height === null) return next;
    const region = this.regionSize(next);
    const old = this.regionSize(before);
    if (!region || !old || region.width * old.height === region.height * old.width) {
      return { ...next, output: before.output };
    }
    const side = width >= height ? 'width' : 'height';
    const size = lockedSize(region, side, Math.max(width, height));
    return { ...next, output: { ...size, ratioLocked } };
  }

  /** The size of what is cut out, or `null` if nothing is left. */
  regionSize(values: Values = this.#values): Size | null {
    const { crop, shape, shapeRatio, placement, trim } = values;
    const input = { crop, shape, shapeRatio, placement, trim };
    const key = `${this.#maskVersion} ${JSON.stringify(input)}`;
    let size = this.#regions.get(key);
    if (size === undefined) {
      const box = regionOf({ source: this.source, mask: this.mask, size: null, ...input });
      size = box && { width: box.w, height: box.h };
      this.#regions.set(key, size);
      // The one before a change and the one during it are asked for in turn.
      if (this.#regions.size > 4) this.#regions.delete(this.#regions.keys().next().value!);
    }
    return size;
  }
}
