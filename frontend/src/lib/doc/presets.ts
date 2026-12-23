// What a new design can start as: the shapes, the units for its size, and ready-made sizes. The frame
// of a photo can have the same shapes.

import type { ShapeSpec } from './types.ts';

export const MIN_SIDE = 16;
export const MAX_SIDE = 8000;
export const DEFAULT_DPI = 300;

export type Unit = 'px' | 'cm' | 'mm' | 'inch';

/** How many of each physical unit make an inch. */
const PER_INCH = { cm: 2.54, mm: 25.4, inch: 1 } as const;

/** Not rounded. A design has `Math.round` of this. */
export function toPx(value: number, unit: Unit, dpi: number): number {
  return unit === 'px' ? value : (value * dpi) / PER_INCH[unit];
}

export function fromPx(px: number, unit: Unit, dpi: number): number {
  return unit === 'px' ? px : (px * PER_INCH[unit]) / dpi;
}

export type ShapeId =
  | 'square'
  | 'circle'
  | 'rectangle'
  | 'rounded'
  | 'oval'
  | 'triangle'
  | 'hexagon'
  | 'star'
  | 'heart';

export type ShapeChoice = {
  id: ShapeId;
  label: string;
  shape: ShapeSpec;
  /** Has one side length: width and height are always the same. */
  oneSide: boolean;
};

export const SHAPES: readonly ShapeChoice[] = [
  { id: 'square', label: 'Square', shape: { kind: 'rect', radius: 0 }, oneSide: true },
  { id: 'circle', label: 'Circle', shape: { kind: 'ellipse' }, oneSide: true },
  { id: 'rectangle', label: 'Rectangle', shape: { kind: 'rect', radius: 0 }, oneSide: false },
  { id: 'rounded', label: 'Rounded', shape: { kind: 'rect', radius: 0.2 }, oneSide: false },
  { id: 'oval', label: 'Oval', shape: { kind: 'ellipse' }, oneSide: false },
  { id: 'triangle', label: 'Triangle', shape: { kind: 'polygon', sides: 3 }, oneSide: false },
  { id: 'hexagon', label: 'Hexagon', shape: { kind: 'polygon', sides: 6 }, oneSide: false },
  { id: 'star', label: 'Star', shape: { kind: 'star', points: 5, inner: 0.4 }, oneSide: false },
  { id: 'heart', label: 'Heart', shape: { kind: 'heart' }, oneSide: false }
];

export function shapeChoice(id: ShapeId): ShapeChoice {
  return SHAPES.find((choice) => choice.id === id)!;
}

/**
 * What a frame with this shape and size can be called, the most exact name first: a square is also a
 * rectangle. A polygon that is neither a triangle nor a hexagon has no name.
 */
export function shapeNames({ shape, w, h }: { shape: ShapeSpec; w: number; h: number }): ShapeId[] {
  const fits = ({ shape: named, oneSide }: ShapeChoice) => {
    if (oneSide && w !== h) return false;
    if (named.kind === 'rect' && shape.kind === 'rect') {
      return named.radius > 0 === shape.radius > 0;
    }
    if (named.kind === 'polygon' && shape.kind === 'polygon') return named.sides === shape.sides;
    return named.kind === shape.kind;
  };
  return SHAPES.filter(fits).map(({ id }) => id);
}

export type Preset = {
  label: string;
  shape: ShapeId;
  width: number;
  height: number;
  unit: Unit;
};

/** The physical ones are at `DEFAULT_DPI`. */
export const PRESETS: readonly Preset[] = [
  { label: 'Square post', shape: 'square', width: 1080, height: 1080, unit: 'px' },
  { label: 'Story', shape: 'rectangle', width: 1080, height: 1920, unit: 'px' },
  { label: 'Wide', shape: 'rectangle', width: 1920, height: 1080, unit: 'px' },
  { label: 'Profile circle', shape: 'circle', width: 800, height: 800, unit: 'px' },
  { label: 'A4', shape: 'rectangle', width: 210, height: 297, unit: 'mm' },
  { label: 'Photo 10 × 15 cm', shape: 'rectangle', width: 10, height: 15, unit: 'cm' },
  { label: 'Round sticker 5 cm', shape: 'circle', width: 5, height: 5, unit: 'cm' }
];
