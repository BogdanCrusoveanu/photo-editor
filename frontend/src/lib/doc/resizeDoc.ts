// The edits of the design itself: its size, shape, background and DPI. They change every item alike,
// also the locked ones: it is the design that changes, not the item.

import { applyCollage } from './collage.ts';
import { toPx } from './geometry.ts';
import { round, same } from './ops.ts';
import {
  DEFAULT_DPI,
  MAX_SIDE,
  MIN_SIDE,
  shapeChoice,
  shapeNames,
  type Preset,
  type ShapeChoice,
  type ShapeId
} from './presets.ts';
import type { DesignDoc, Fill, Item } from './types.ts';

/** `keep`: items stay as far from the centre as they are. `scale`: they grow with the design. */
export type ResizeMode = 'keep' | 'scale';

export type DesignSize = { width: number; height: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const sideFor = (px: number) => clamp(Math.round(px), MIN_SIDE, MAX_SIDE);

/** An item that covers the design exactly, also one that lies on its side. */
function fills(item: Item, { width, height }: DesignSize): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;
  const onSide = Math.abs(item.rotation) === 90;
  return (
    (onSide || item.rotation === 0 || item.rotation === 180) &&
    near(item.x, width / 2) &&
    near(item.y, height / 2) &&
    near(item.w, onSide ? height : width) &&
    near(item.h, onSide ? width : height)
  );
}

/** Everything about an item that is a length, `factor` times as long. */
function scaleLook(item: Item, factor: number): Item {
  const scaled = (value: number) => round(value * factor);
  const next = {
    ...item,
    stroke: item.stroke && { ...item.stroke, width: scaled(item.stroke.width) },
    shadow: item.shadow && {
      ...item.shadow,
      x: scaled(item.shadow.x),
      y: scaled(item.shadow.y),
      blur: scaled(item.shadow.blur)
    }
  };
  if (next.kind === 'text') next.size = clamp(scaled(next.size), 4, 2000);
  return next;
}

/** A new size for the design. Items that fill it keep filling it. */
export function resizeDoc(doc: DesignDoc, size: DesignSize, mode: ResizeMode): DesignDoc {
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height)) return doc;
  const width = sideFor(size.width);
  const height = sideFor(size.height);
  if (width === doc.width && height === doc.height) return doc;
  const factor = mode === 'scale' ? Math.min(width / doc.width, height / doc.height) : 1;

  const items = doc.items.map((item): Item => {
    const next = mode === 'scale' ? scaleLook(item, factor) : { ...item };
    if (fills(item, doc)) {
      const onSide = Math.abs(item.rotation) === 90;
      next.x = round(width / 2);
      next.y = round(height / 2);
      next.w = onSide ? height : width;
      next.h = onSide ? width : height;
    } else {
      next.x = round(width / 2 + (item.x - doc.width / 2) * factor);
      next.y = round(height / 2 + (item.y - doc.height / 2) * factor);
      next.w = Math.max(4, round(item.w * factor));
      next.h = Math.max(4, round(item.h * factor));
    }
    return next;
  });

  const collage = doc.collage &&
    mode === 'scale' && {
      ...doc.collage,
      gap: round(doc.collage.gap * factor),
      padding: round(doc.collage.padding * factor)
    };
  // The cells follow the new size.
  return applyCollage({ ...doc, width, height, items, collage: collage || doc.collage });
}

/**
 * A new width or height. With the ratio locked the other side follows, and neither goes past its
 * limits.
 */
export function setDesignSide(
  doc: DesignDoc,
  side: keyof DesignSize,
  px: number,
  mode: ResizeMode
): DesignDoc {
  const other = side === 'width' ? 'height' : 'width';
  if (!doc.lockRatio) return resizeDoc(doc, { ...doc, [side]: px }, mode);
  const ratio = doc[other] / doc[side];
  // Rounded towards the inside, so that the other side does not have to be cut off at a limit.
  const least = Math.ceil((MIN_SIDE * doc[side]) / doc[other]);
  const most = Math.floor((MAX_SIDE * doc[side]) / doc[other]);
  const length = sideFor(clamp(px, least, most));
  const size = { ...doc, [side]: length, [other]: length * ratio };
  return resizeDoc(doc, size, mode);
}

/** The same document when every value is already there. */
function withDesign(doc: DesignDoc, values: Partial<Omit<DesignDoc, 'items'>>): DesignDoc {
  const unchanged = Object.entries(values).every(([key, value]) =>
    same(doc[key as keyof DesignDoc], value)
  );
  return unchanged ? doc : { ...doc, ...values };
}

/** A square or a circle: the design has one side length. */
const hasOneSide = ({ shape, lockRatio, width, height }: DesignDoc) =>
  lockRatio &&
  width === height &&
  (shape.kind === 'ellipse' || (shape.kind === 'rect' && shape.radius === 0));

/** What the design's shape is called, or `undefined` for one without a name. */
export function designShapeName(doc: DesignDoc): ShapeId | undefined {
  const names = shapeNames({ shape: doc.shape, w: doc.width, h: doc.height });
  return names.find((name) => hasOneSide(doc) || !shapeChoice(name).oneSide);
}

/** Square and Circle make both sides as long as the shorter one. */
export function setDesignShape(
  doc: DesignDoc,
  { shape, oneSide }: ShapeChoice,
  mode: ResizeMode
): DesignDoc {
  const side = Math.min(doc.width, doc.height);
  const sized = oneSide ? resizeDoc(doc, { width: side, height: side }, mode) : doc;
  // A square that becomes a rectangle is free again. A ratio that the user locked stays.
  const lockRatio = oneSide || (doc.lockRatio && !hasOneSide(doc));
  return withDesign(sized, { shape: { ...shape }, lockRatio });
}

/** The size of a preset in pixels. */
export function presetSize({ width, height, unit }: Preset): DesignSize {
  return {
    width: Math.round(toPx(width, unit, DEFAULT_DPI)),
    height: Math.round(toPx(height, unit, DEFAULT_DPI))
  };
}

/** Shape and size at once, and the DPI of a preset that is meant for paper. */
export function applyPreset(doc: DesignDoc, preset: Preset, mode: ResizeMode): DesignDoc {
  const { shape, oneSide } = shapeChoice(preset.shape);
  return withDesign(resizeDoc(doc, presetSize(preset), mode), {
    shape: { ...shape },
    lockRatio: oneSide,
    dpi: preset.unit === 'px' ? doc.dpi : DEFAULT_DPI
  });
}

export const setLockRatio = (doc: DesignDoc, lockRatio: boolean) => withDesign(doc, { lockRatio });

/** The size in pixels stays, so this changes only what it is in cm, mm and inches. */
export const setDpi = (doc: DesignDoc, dpi: number) =>
  Number.isFinite(dpi) && dpi > 0 ? withDesign(doc, { dpi }) : doc;

export const setBackground = (doc: DesignDoc, background: Fill) => withDesign(doc, { background });

/** The background as another kind, with the colour that it had. */
export function backgroundAs(fill: Fill, kind: Fill['kind']): Fill {
  if (fill.kind === kind) return fill;
  const color = fill.kind === 'solid' ? fill.color : fill.kind === 'linear' ? fill.from : '#ffffff';
  if (kind === 'none') return { kind };
  if (kind === 'solid') return { kind, color };
  // Two colours that differ, so that the gradient can be seen.
  const blue = color.toLowerCase().startsWith('#0b63ce');
  return { kind, angle: 180, from: color, to: blue ? '#ffffff' : '#0b63ce' };
}
