// Positions, rotation and units. Angles are degrees clockwise on screen, where y points down.

export type Point = { x: number; y: number };
/** An upright box, `x` and `y` at its top left corner. */
export type Box = { x: number; y: number; w: number; h: number };
/** A box as items have it: `x` and `y` at the centre, turned around it. */
export type RotatedBox = { x: number; y: number; w: number; h: number; rotation: number };
export type Unit = 'px' | 'cm' | 'mm' | 'inch';

export type Placement = { fit: 'cover' | 'contain'; zoom: number; panX: number; panY: number };
/** Width and height of a photo, in its own pixels. */
export type PhotoSize = { width: number; height: number };

export const MAX_PHOTO_ZOOM = 10;

/** Where a photo is drawn in its frame, see `document-model.md § Placing a photo in its frame`. */
export function placeImage(
  frameW: number,
  frameH: number,
  imgW: number,
  imgH: number,
  { fit, zoom, panX, panY }: Placement
): Box {
  const scale = (fit === 'cover' ? Math.max : Math.min)(frameW / imgW, frameH / imgH) * zoom;
  const w = imgW * scale;
  const h = imgH * scale;
  const x = (frameW - w) / 2 + (panX * Math.abs(w - frameW)) / 2;
  const y = (frameH - h) / 2 + (panY * Math.abs(h - frameH)) / 2;
  return { x, y, w, h };
}

export type PlacementChange = {
  /** How much larger the photo gets. */
  scale?: number;
  /** Two points of the frame's box: what was under `from` comes to be under `to`. */
  from?: Point;
  to?: Point;
};

/**
 * Zooms a photo and moves it in its frame, both as far as they go. Without points it zooms around the
 * middle of the frame.
 */
export function movePlacement(
  frameW: number,
  frameH: number,
  { width, height }: PhotoSize,
  placement: Placement,
  { scale = 1, from = { x: frameW / 2, y: frameH / 2 }, to = from }: PlacementChange
): Placement {
  const zoom = clamp(roundTo(placement.zoom * scale, 4), 1, MAX_PHOTO_ZOOM);
  const grown = zoom / placement.zoom;
  const before = placeImage(frameW, frameH, width, height, placement);

  const pan = (was: number, start: number, end: number, frame: number, size: number) => {
    const room = Math.abs(size - frame) / 2;
    // It cannot move, so a new value would only show later, when the frame gets another ratio.
    if (room < 0.005) return was;
    const edge = end - start * grown;
    return clamp(roundTo((edge - (frame - size) / 2) / room, 6), -1, 1);
  };
  return {
    fit: placement.fit,
    zoom,
    panX: pan(placement.panX, from.x - before.x, to.x, frameW, before.w * grown),
    panY: pan(placement.panY, from.y - before.y, to.y, frameH, before.h * grown)
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Never -0. */
const roundTo = (value: number, digits: number) =>
  Math.round(value * 10 ** digits) / 10 ** digits || 0;

export function rotatePoint(point: Point, centre: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  return { x: centre.x + dx * cos - dy * sin, y: centre.y + dx * sin + dy * cos };
}

/** Top left, top right, bottom right, bottom left, as they are before turning. */
export function cornerPoints(box: RotatedBox): [Point, Point, Point, Point] {
  const at = (sx: number, sy: number) =>
    rotatePoint({ x: box.x + (sx * box.w) / 2, y: box.y + (sy * box.h) / 2 }, box, box.rotation);
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}

/** A point of the design, in the box from (0, 0) to (w, h) that an item is drawn into. */
export function toItemBox(
  item: RotatedBox & { flipX: boolean; flipY: boolean },
  point: Point
): Point {
  const upright = rotatePoint(point, item, -item.rotation);
  const x = upright.x - (item.x - item.w / 2);
  const y = upright.y - (item.y - item.h / 2);
  return { x: item.flipX ? item.w - x : x, y: item.flipY ? item.h - y : y };
}

/** The upright box around a turned one. */
export function rotatedBounds(box: RotatedBox): Box {
  const points = cornerPoints(box);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** The smallest box around all of them, or null for none. */
export function uniteBoxes(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
}

/** The same direction, -180 < result <= 180. */
export function normalizeAngle(degrees: number): number {
  // Angles already in range stay exactly as they are.
  if (degrees > -180 && degrees <= 180) return degrees;
  const turned = ((degrees % 360) + 360) % 360;
  return turned > 180 ? turned - 360 : turned;
}

const PER_INCH = { cm: 2.54, mm: 25.4, inch: 1 } as const;

export function toPx(value: number, unit: Unit, dpi: number): number {
  return unit === 'px' ? value : (value / PER_INCH[unit]) * dpi;
}

export function fromPx(px: number, unit: Unit, dpi: number): number {
  return unit === 'px' ? px : (px / dpi) * PER_INCH[unit];
}

/**
 * Where `frame` comes to be when whatever changed `from` into `to` is done to it too: a move, a
 * resize along the axes of `from`, and a turn. A shear that this would need is left out.
 */
export function carryFrame(frame: RotatedBox, from: RotatedBox, to: RotatedBox): RotatedBox {
  const origin = { x: 0, y: 0 };
  const change = (point: Point) => {
    const local = rotatePoint(point, origin, -from.rotation);
    const scaled = { x: (local.x * to.w) / from.w, y: (local.y * to.h) / from.h };
    return rotatePoint(scaled, origin, to.rotation);
  };
  const centre = change({ x: frame.x - from.x, y: frame.y - from.y });
  const along = change(rotatePoint({ x: 1, y: 0 }, origin, frame.rotation));
  const down = change(rotatePoint({ x: 0, y: 1 }, origin, frame.rotation));
  return {
    x: to.x + centre.x,
    y: to.y + centre.y,
    w: frame.w * Math.hypot(along.x, along.y),
    h: frame.h * Math.hypot(down.x, down.y),
    rotation: normalizeAngle((Math.atan2(along.y, along.x) * 180) / Math.PI)
  };
}
