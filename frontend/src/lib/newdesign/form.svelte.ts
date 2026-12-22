// What the user has chosen for a new design, and the document that comes of it.

import { z } from 'zod';
import { createDoc } from '#lib/doc/create.ts';
import {
  DEFAULT_DPI,
  fromPx,
  MAX_SIDE,
  MIN_SIDE,
  SHAPES,
  shapeChoice,
  toPx,
  type Preset,
  type ShapeId,
  type Unit
} from '#lib/doc/presets.ts';
import type { DesignDoc, Fill } from '#lib/doc/types.ts';

export type Background = 'transparent' | 'white' | 'color';

const KEY = 'new-design';

const choice = z.object({
  shape: z.enum(SHAPES.map((shape) => shape.id)),
  width: z.number().positive(),
  height: z.number().positive(),
  unit: z.enum(['px', 'cm', 'mm', 'inch']),
  dpi: z.number().int().positive().max(2400),
  lock: z.boolean(),
  background: z.enum(['transparent', 'white', 'color']).nullable(),
  color: z.string().regex(/^#([0-9a-f]{6}|[0-9a-f]{8})$/i)
});

function stored(): Partial<z.infer<typeof choice>> {
  try {
    return choice.safeParse(JSON.parse(localStorage.getItem(KEY) ?? 'null')).data ?? {};
  } catch {
    return {};
  }
}

export class NewDesign {
  shape = $state<ShapeId>('square');
  /** In `unit`, and not rounded, so that changing the unit and back changes nothing. */
  width = $state(1080);
  height = $state(1080);
  unit = $state<Unit>('px');
  dpi = $state(DEFAULT_DPI);
  /** The ratio lock of the shapes that have two sides. */
  lock = $state(false);
  /** `null` until the user picks one: the shape then decides. */
  picked = $state<Background | null>(null);
  color = $state('#0b63ce');
  /** Width for each height, as it was when the two were last set apart from the lock. */
  private ratio = 1;

  /** Starts with what was chosen last. */
  constructor() {
    const { background, ...last } = stored();
    Object.assign(this, last);
    if (background !== undefined) this.picked = background;
    if (this.oneSide) this.height = this.width;
    this.keepRatio();
  }

  get oneSide(): boolean {
    return shapeChoice(this.shape).oneSide;
  }

  get background(): Background {
    if (this.picked) return this.picked;
    return this.shape === 'square' || this.shape === 'rectangle' ? 'white' : 'transparent';
  }

  /** The size the design gets, which may be out of bounds. */
  get pixels(): { width: number; height: number } {
    return {
      width: Math.round(toPx(this.width, this.unit, this.dpi)),
      height: Math.round(toPx(this.height, this.unit, this.dpi))
    };
  }

  /** Why a side cannot be used, or `''`. */
  error(side: 'width' | 'height'): string {
    const px = this.pixels[side];
    if (px >= MIN_SIDE && px <= MAX_SIDE) return '';
    const low = px < MIN_SIDE;
    const limit = low ? MIN_SIDE : MAX_SIDE;
    let text = `${low ? 'At least' : 'At most'} ${limit} px`;
    if (this.unit !== 'px') {
      // Rounded towards the inside, so that the number shown is one that works.
      const exact = fromPx(limit, this.unit, this.dpi) * 100;
      const shown = (low ? Math.ceil(exact) : Math.floor(exact)) / 100;
      text += ` (${shown} ${this.unit} at ${this.dpi} DPI)`;
    }
    return text;
  }

  get valid(): boolean {
    return !this.error('width') && !this.error('height');
  }

  setShape(shape: ShapeId): void {
    this.shape = shape;
    if (this.oneSide) this.height = this.width;
    this.keepRatio();
  }

  setWidth(width: number): void {
    this.width = width;
    if (this.oneSide) this.height = width;
    else if (this.lock) this.height = this.whole(width / this.ratio);
  }

  setHeight(height: number): void {
    this.height = height;
    if (this.lock) this.width = this.whole(height * this.ratio);
  }

  setLock(lock: boolean): void {
    this.lock = lock;
    this.keepRatio();
  }

  /** The design keeps its size in pixels, said in another unit. */
  setUnit(unit: Unit): void {
    const convert = (value: number) => fromPx(toPx(value, this.unit, this.dpi), unit, this.dpi);
    const width = convert(this.width);
    const height = convert(this.height);
    this.unit = unit;
    this.width = this.whole(width);
    this.height = this.whole(height);
  }

  applyPreset(preset: Preset): void {
    this.shape = preset.shape;
    this.width = preset.width;
    this.height = preset.height;
    this.unit = preset.unit;
    if (preset.unit !== 'px') this.dpi = DEFAULT_DPI;
    this.keepRatio();
  }

  matches(preset: Preset): boolean {
    const px = (value: number) => Math.round(toPx(value, preset.unit, DEFAULT_DPI));
    return (
      this.shape === preset.shape &&
      this.pixels.width === px(preset.width) &&
      this.pixels.height === px(preset.height)
    );
  }

  get fill(): Fill {
    if (this.background === 'transparent') return { kind: 'none' };
    return { kind: 'solid', color: this.background === 'white' ? '#ffffff' : this.color };
  }

  doc(): DesignDoc {
    return createDoc({
      ...this.pixels,
      dpi: this.dpi,
      shape: { ...shapeChoice(this.shape).shape },
      lockRatio: this.oneSide || this.lock,
      background: this.fill
    });
  }

  remember(): void {
    const { shape, width, height, unit, dpi, lock, picked: background, color } = this;
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({ shape, width, height, unit, dpi, lock, background, color })
      );
    } catch {
      // The next design starts from the defaults.
    }
  }

  private keepRatio(): void {
    // A half-typed size has no ratio to keep.
    if (this.width > 0 && this.height > 0) this.ratio = this.width / this.height;
  }

  /** Pixels come in whole numbers. */
  private whole(value: number): number {
    return this.unit === 'px' ? Math.round(value) : value;
  }
}
