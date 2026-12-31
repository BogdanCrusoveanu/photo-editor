// One image in the PNG creator: its pixels, what the tools say about it, and undo.

import type { ShapeSpec } from '#lib/doc/types.ts';
import { grown, inside, overlap, union, type Box } from './boxes.ts';
import { Stroke, type Brush, type Point } from './brush.ts';
import { regionOf, type ComposeInput, type Pixels, type Size } from './compose.ts';
import { cleanBox, reachOf, refineBox, refinedBox, smaller, type Edges } from './edges.ts';
import { History, type Step } from './history.ts';
import { applySelection, SELECTION_REACH, type Selection, type WandMode } from './wand.ts';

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
  edges: Edges;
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

type MaskStep = Extract<Step<Values>, { kind: 'mask' }>;

export class CutoutSession {
  readonly source: Pixels;
  /** One byte per pixel, 255 = keep. Change it with `changeMask` and the strokes only. */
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
  // More caches: working out an edge looks at every pixel several times.
  /** The last two edges: the one before a change and the one during it are asked for in turn. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, nothing is drawn from it
  #edged = new Map<string, { mask: Uint8Array; stale: Box | null }>();
  #cleaned: { mask: Uint8Array; source: Pixels; stale: Box | null } | null = null;
  /** How many pixels are not fully kept, and a box that has them all. */
  #removed = 0;
  #removedBox: Box | null = null;
  /** Where the mask changed since `takeChanged`. */
  #changed: Box | null = null;
  /** The stroke that is being painted. */
  #stroke: Stroke | null = null;
  #opaque: Uint8Array | null = null;
  /** The last click of the wand, the step it made, and the version of the history right after it. */
  #selected: { click: object; step: MaskStep | null; version: number } | null = null;

  /** `mask` is what was kept of the image before, if it was cut out already. Undo stops there. */
  constructor(source: Pixels, name: string, mask?: Uint8Array) {
    this.source = source;
    this.name = name;
    this.mask = mask ?? new Uint8Array(source.width * source.height).fill(255);
    this.#start = {
      crop: { x: 0, y: 0, w: source.width, h: source.height },
      shape: null,
      shapeRatio: null,
      placement: null,
      output: { width: null, height: null, ratioLocked: true },
      trim: false,
      edges: { soft: 0, shift: 0 }
    };
    this.#values = this.#start;
    for (const keep of this.mask) if (keep < 255) this.#removed++;
    if (this.#removed > 0) this.#removedBox = this.#start.crop;
  }

  get values() {
    return this.#values;
  }

  /** Changes whenever the mask does. */
  get maskVersion() {
    return this.#maskVersion;
  }

  /** What the tools say, with the image and the mask as they are: cheap to ask for. */
  get settings(): ComposeInput {
    // Read, so that what is derived from the input follows the mask.
    void this.#maskVersion;
    const { output, crop, shape, shapeRatio, placement, trim } = this.#values;
    const { width, height } = output;
    const size = width === null || height === null ? null : { width, height };
    const { source, mask } = this;
    return { source, mask, size, crop, shape, shapeRatio, placement, trim };
  }

  /** What the picture is made from: the settings, with the edge of the cutout worked out. */
  get input(): ComposeInput {
    const settings = this.settings;
    const mask = this.#refined(this.#values.edges);
    if (!this.isCut) return { ...settings, mask };
    if (this.#cleaned?.mask !== mask) {
      // Without a removed pixel it would be the image itself, so only their box is worked out.
      const source = { ...this.source, data: this.source.data.slice() };
      this.#cleaned = { mask, source, stale: this.#removedBox };
    }
    const cleaned = this.#cleaned;
    if (cleaned.stale) {
      const box = refinedBox(cleaned.stale, this.#values.edges);
      cleanBox(cleaned.source, this.source, mask, box);
      cleaned.stale = null;
    }
    return { ...settings, source: cleaned.source, mask };
  }

  /**
   * Where `input` may differ because the mask changed since the last call, or `null`. The box can
   * reach past the image.
   */
  takeChanged(): Box | null {
    const changed = this.#changed;
    this.#changed = null;
    return changed && grown(changed, reachOf(this.#values.edges));
  }

  /** The picture as it was opened, with the same tools. */
  get original(): ComposeInput {
    this.#opaque ??= new Uint8Array(this.mask.length).fill(255);
    return { ...this.settings, mask: this.#opaque };
  }

  /** Whether any part of the image is taken away. */
  get isCut() {
    void this.#maskVersion;
    return this.#removed + (this.#stroke?.removed ?? 0) > 0;
  }

  #refined(edges: Edges): Uint8Array {
    if (!this.isCut || (edges.soft === 0 && edges.shift === 0)) return this.mask;
    const key = `${edges.soft} ${edges.shift}`;
    let edged = this.#edged.get(key);
    if (!edged) {
      // Where nothing is removed, the edge settings change nothing.
      edged = { mask: this.mask.slice(), stale: this.#removedBox };
      this.#edged.set(key, edged);
      if (this.#edged.size > 2) this.#edged.delete(this.#edged.keys().next().value!);
    }
    if (edged.stale) {
      const { width, height } = this.source;
      refineBox(edged.mask, this.mask, width, height, edges, edged.stale);
      edged.stale = null;
    }
    return edged.mask;
  }

  /** Takes away what `keep` does not keep, in one step. Says whether that changed anything. */
  cutOut(keep: Uint8Array): boolean {
    const before = this.#maskVersion;
    this.changeMask(this.#start.crop, smaller(this.mask, keep));
    return this.#maskVersion !== before;
  }

  /** Whether the picture is the image as it was opened. */
  get untouched() {
    const { output, ...values } = this.#values;
    const { output: startOutput, ...start } = this.#start;
    return (
      same(values, start) &&
      output.width === startOutput.width &&
      output.height === startOutput.height &&
      !this.isCut
    );
  }

  get canUndo() {
    void this.#steps;
    return this.#history.canUndo || this.isChanging;
  }

  /** Whether a stroke or a drag is still going on that has changed something. */
  get isChanging() {
    void this.#steps;
    return this.#before !== null || !!this.#stroke?.box;
  }

  /** The last thing done. The same one again when what came after it is undone. */
  get lastStep(): object | undefined {
    void this.#steps;
    return this.#history.last;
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
    this.#endStroke();
    const before = this.#before;
    this.#before = null;
    if (!before || same(before, this.#values)) return;
    this.#history.push({ kind: 'values', before, after: this.#values });
    this.#steps++;
  }

  cancel() {
    const box = this.#stroke?.box;
    if (box) {
      const before = this.#read(this.#stroke!.before, box);
      this.#removed += this.#stroke!.removed;
      this.#stroke = null;
      this.#write(box, before);
      this.#steps++;
    }
    this.#stroke = null;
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

  /** Starts a stroke of the brush. `commit` makes it one step, `cancel` takes it back. */
  startStroke(brush: Brush) {
    this.commit();
    const { width, height } = this.source;
    this.#stroke = new Stroke({ width, height, data: this.mask }, brush);
  }

  /** Paints on to these points of the image. Does nothing once the stroke has ended. */
  paint(points: Point[]) {
    const box = this.#stroke?.add(points);
    if (!box) return;
    this.#touch(box);
    this.#steps++;
  }

  #endStroke() {
    const stroke = this.#stroke;
    if (!stroke) return;
    this.#removed += stroke.removed;
    this.#stroke = null;
    const { box } = stroke;
    if (!box) return;
    if (this.#removed === 0) this.#removedBox = null;
    const before = this.#read(stroke.before, box);
    this.#history.push({ kind: 'mask', box, before, after: this.#read(this.mask, box) });
    this.#steps++;
  }

  /** The part of a mask of the whole image that is inside `box`. */
  #read(mask: Uint8Array, box: Box): Uint8Array {
    const part = new Uint8Array(box.w * box.h);
    for (let y = 0; y < box.h; y++) {
      const start = (box.y + y) * this.source.width + box.x;
      part.set(mask.subarray(start, start + box.w), y * box.w);
    }
    return part;
  }

  /** Sets the mask inside `box` to `after`, one byte per pixel of the box. */
  changeMask(box: Box, after: Uint8Array) {
    this.commit();
    const area = inside(box, this.#start.crop);
    if (!same(area, box) || after.length !== box.w * box.h) {
      throw new RangeError('The mask change does not fit the image.');
    }
    const before = this.#read(this.mask, box);
    if (before.every((keep, i) => keep === after[i])) return;
    this.#write(box, after);
    this.#history.push({ kind: 'mask', box, before, after: after.slice() });
    this.#steps++;
  }

  /** Whether `click` was the last thing done, so that another selection can take its place. */
  canReselect(click: object): boolean {
    const last = this.#selected;
    return (
      last?.click === click &&
      last.version === this.#history.version &&
      !this.#stroke &&
      !this.#before
    );
  }

  /**
   * Removes or brings back what the wand selected, in one step. The same `click` again replaces what
   * it did before, if nothing else was done since.
   */
  select(selection: Selection, mode: WandMode, click: object) {
    this.commit();
    const old = this.canReselect(click) ? this.#selected!.step : null;
    let step: MaskStep | null = null;
    const reach = selection.box && grown(selection.box, SELECTION_REACH);
    const both = union(reach, old?.box ?? null);
    const box = both && overlap(both, this.#start.crop);
    if (box) {
      const now = this.#read(this.mask, box);
      const before = old ? now.slice() : now;
      if (old) {
        for (let y = 0; y < old.box.h; y++) {
          const row = old.before.subarray(y * old.box.w, (y + 1) * old.box.w);
          before.set(row, (old.box.y - box.y + y) * box.w + old.box.x - box.x);
        }
      }
      const after = applySelection(before, this.#read(selection.data, box), box.w, box.h, mode);
      if (now.some((keep, i) => keep !== after[i])) this.#write(box, after);
      if (before.some((keep, i) => keep !== after[i])) step = { kind: 'mask', box, before, after };
    }
    if (old) this.#history.dropLast();
    if (step) this.#history.push(step);
    this.#selected = { click, step, version: this.#history.version };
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
      for (let x = 0; x < box.w; x++) {
        const next = bytes[y * box.w + x]!;
        this.#removed += (next < 255 ? 1 : 0) - (this.mask[start + x]! < 255 ? 1 : 0);
        this.mask[start + x] = next;
      }
    }
    this.#touch(box);
  }

  /** The mask has changed inside `box`: what was worked out from it is no longer right there. */
  #touch(box: Box) {
    this.#removedBox = this.isCut ? union(this.#removedBox, box) : null;
    for (const edged of this.#edged.values()) edged.stale = union(edged.stale, box);
    if (this.#cleaned) this.#cleaned.stale = union(this.#cleaned.stale, box);
    this.#changed = union(this.#changed, box);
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
    const { crop, shape, shapeRatio, placement, trim, edges } = values;
    const input = { crop, shape, shapeRatio, placement, trim };
    const key = `${this.#maskVersion} ${JSON.stringify([input, edges])}`;
    let size = this.#regions.get(key);
    if (size === undefined) {
      // Only trimming looks at the mask.
      const mask = trim ? this.#refined(edges) : this.mask;
      const box = regionOf({ source: this.source, mask, size: null, ...input });
      size = box && { width: box.w, height: box.h };
      this.#regions.set(key, size);
      // The one before a change and the one during it are asked for in turn.
      if (this.#regions.size > 4) this.#regions.delete(this.#regions.keys().next().value!);
    }
    return size;
  }
}
