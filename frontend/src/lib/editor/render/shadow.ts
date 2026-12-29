// The shadow of an item. It is cast by what the item paints, so it follows a shape and the visible
// edge of a transparent photo. A canvas measures a shadow in its own pixels and ignores its
// transform, so offset and blur are scaled here, which makes it look the same at every zoom.

import type { Shadow } from '#lib/doc/types.ts';

type Paint = (ctx: CanvasRenderingContext2D) => void;

/** Far enough that what casts the shadow lands beside every canvas, and only the shadow on it. */
const FAR = 100_000;

/** A blur of `b` fades over one and a half times `b`: its standard deviation is half of it. */
const TAIL = 1.5;
/** A canvas with more pixels than this, as an export may need, is not held on to. */
const HELD = 4096 * 4096;

let cast: HTMLCanvasElement | undefined;
let faded: HTMLCanvasElement | undefined;

/** A canvas of at least this size, cleared. It only grows, because a new size is costly. */
function cleared(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width < width) canvas.width = width;
  if (canvas.height < height) canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

/** Empties a working canvas that has grown too large to hold on to. */
export function release(canvas: HTMLCanvasElement) {
  if (canvas.width * canvas.height > HELD) canvas.width = canvas.height = 0;
}

type Area = { x: number; y: number; width: number; height: number };

/** The box from (0, 0) to (w, h), grown by `pad`, in the pixels of the canvas. */
function boundsOf(matrix: DOMMatrix, w: number, h: number, pad: number) {
  const { a, b, c, d, e, f } = matrix;
  const corners = [
    [-pad, -pad],
    [w + pad, -pad],
    [-pad, h + pad],
    [w + pad, h + pad]
  ] as const;
  const xs = corners.map(([px, py]) => a * px + c * py + e);
  const ys = corners.map(([px, py]) => b * px + d * py + f);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys)
  };
}

/** A shadow in the pixels of a canvas with this transform. */
function inPixels({ x, y, blur }: Shadow, { a, b }: DOMMatrix) {
  const scale = Math.hypot(a, b);
  return { dx: x * scale, dy: y * scale, blur: blur * scale };
}

const areaOf = (left: number, top: number, right: number, bottom: number): Area => {
  const x = Math.floor(left);
  const y = Math.floor(top);
  return { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
};

/**
 * Paints the box from (0, 0) to (w, h) with its shadow, both as one thing at the opacity of `ctx`.
 * `pad` is how far the paint reaches past the box.
 */
export function paintWithShadow(
  ctx: CanvasRenderingContext2D,
  shadow: Shadow,
  w: number,
  h: number,
  paint: Paint,
  pad = 0
) {
  const matrix = ctx.getTransform();
  const { width, height } = ctx.canvas;
  if (ctx.globalAlpha >= 1) {
    castShadow(ctx, shadow, w, h, paint, pad, width, height);
    paint(ctx);
    return;
  }
  // The shadow must not show through an item that is see-through, so both are painted apart first,
  // on a canvas as large as the part of them that shows.
  const item = boundsOf(matrix, w, h, pad);
  const { dx, dy, blur } = inPixels(shadow, matrix);
  const reach = blur * TAIL;
  const area = areaOf(
    Math.max(0, Math.min(item.left, item.left + dx - reach)),
    Math.max(0, Math.min(item.top, item.top + dy - reach)),
    Math.min(width, Math.max(item.right, item.right + dx + reach)),
    Math.min(height, Math.max(item.bottom, item.bottom + dy + reach))
  );
  if (area.width <= 0 || area.height <= 0) return;

  faded ??= document.createElement('canvas');
  const own = cleared(faded, area.width, area.height);
  const { a, b, c, d, e, f } = matrix;
  own.setTransform(a, b, c, d, e - area.x, f - area.y);
  castShadow(own, shadow, w, h, paint, pad, area.width, area.height);
  paint(own);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const { x, y } = area;
  ctx.drawImage(faded, 0, 0, area.width, area.height, x, y, area.width, area.height);
  ctx.restore();
  release(faded);
}

/** Draws only the shadow, onto the part of `ctx` from (0, 0) to the given size. */
function castShadow(
  ctx: CanvasRenderingContext2D,
  shadow: Shadow,
  w: number,
  h: number,
  paint: Paint,
  pad: number,
  canvasWidth: number,
  canvasHeight: number
) {
  const matrix = ctx.getTransform();
  const { dx, dy, blur } = inPixels(shadow, matrix);
  const reach = blur * TAIL;
  const item = boundsOf(matrix, w, h, pad);
  // Only the part of the item whose shadow can reach the canvas, which may be beside the canvas.
  const { x, y, width, height } = areaOf(
    Math.max(item.left, -dx - reach),
    Math.max(item.top, -dy - reach),
    Math.min(item.right, canvasWidth - dx + reach),
    Math.min(item.bottom, canvasHeight - dy + reach)
  );
  if (width <= 0 || height <= 0) return;

  cast ??= document.createElement('canvas');
  const own = cleared(cast, width, height);
  const { a, b, c, d, e, f } = matrix;
  own.setTransform(a, b, c, d, e - x, f - y);
  paint(own);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowColor = shadow.color;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = dx - FAR;
  ctx.shadowOffsetY = dy;
  ctx.drawImage(cast, 0, 0, width, height, x + FAR, y, width, height);
  ctx.restore();
  release(cast);
}
