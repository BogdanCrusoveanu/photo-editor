// How an item looks. Screen, export and thumbnails all draw through here, see
// `editor-engine.md § Rendering items`. Opacity, position and rotation are set by the caller.

import { placeImage } from '#lib/doc/geometry.ts';
import { tracePath } from '#lib/doc/shapes.ts';
import type { Fill, Item, PhotoItem, ShapeSpec, Stroke, TextItem } from '#lib/doc/types.ts';
import { isNeutral } from './adjust.ts';
import { drawText, textOverhang } from './drawText.ts';
import type { ImageSource } from './imageCache.ts';
import { paintWithShadow, release } from './shadow.ts';

const FRAME_GREY = '#e4e6e9';
const FRAME_INK = '#5b626b';

type Flippable = Pick<Item, 'w' | 'h' | 'flipX' | 'flipY'>;

/** Mirrors the item's box onto itself. Doing it twice undoes it. */
export function applyFlip(
  ctx: { translate(x: number, y: number): void; scale(x: number, y: number): void },
  { w, h, flipX, flipY }: Flippable
) {
  if (!flipX && !flipY) return;
  ctx.translate(flipX ? w : 0, flipY ? h : 0);
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
}

/** Fills the box from (0, 0) to (w, h). A linear angle reads as in CSS: 0 up, 90 to the right. */
export function paintFill(ctx: CanvasRenderingContext2D, fill: Fill, w: number, h: number) {
  if (fill.kind === 'none') return;
  if (fill.kind === 'solid') {
    ctx.fillStyle = fill.color;
  } else {
    const angle = (fill.angle * Math.PI) / 180;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    // Long enough for the two colours to end exactly in opposite corners.
    const half = (Math.abs(w * sin) + Math.abs(h * cos)) / 2;
    const gradient = ctx.createLinearGradient(
      w / 2 - sin * half,
      h / 2 + cos * half,
      w / 2 + sin * half,
      h / 2 - cos * half
    );
    gradient.addColorStop(0, fill.from);
    gradient.addColorStop(1, fill.to);
    ctx.fillStyle = gradient;
  }
  ctx.fillRect(0, 0, w, h);
}

/**
 * Draws the item into the box from (0, 0) to (w, h). `hints` are for the screen of the editor, and
 * not a part of the design: what to do with an empty frame.
 */
export function drawItem(
  ctx: CanvasRenderingContext2D,
  item: Item,
  images: ImageSource,
  hints = false
) {
  if (item.kind === 'text') {
    paintText(ctx, item);
    return;
  }
  const note = item.kind === 'photo' ? noteOn(item, images, hints) : null;
  const paint = (own: CanvasRenderingContext2D) => paintItem(own, item, images, note);
  // Paint that lies on other paint, at less than full opacity, would let it show through.
  const layered = (item.stroke?.width ?? 0) > 0 || note !== null;
  if (item.shadow) {
    paintWithShadow(ctx, item.shadow, item.w, item.h, paint);
  } else if (ctx.globalAlpha < 1 && layered) {
    drawAsOne(ctx, item.w, item.h, paint);
  } else {
    paint(ctx);
  }
}

function paintText(ctx: CanvasRenderingContext2D, item: TextItem) {
  const paint = (own: CanvasRenderingContext2D) => {
    own.save();
    applyFlip(own, item);
    drawText(own, item);
    own.restore();
  };
  // Also here: the outline must not show through letters that are see-through with the item.
  if (item.shadow) {
    paintWithShadow(ctx, item.shadow, item.w, item.h, paint, textOverhang(item));
  } else if (ctx.globalAlpha < 1 && (item.stroke?.width ?? 0) > 0) {
    drawAsOne(ctx, item.w, item.h, paint, textOverhang(item));
  } else {
    paint(ctx);
  }
}

/** What a frame says that shows no photo. */
function noteOn({ content }: PhotoItem, images: ImageSource, hints: boolean): string | null {
  if (!content) return hints ? 'Add a photo' : null;
  return images.state(content.assetId) === 'failed' ? 'Retry' : null;
}

function paintItem(
  ctx: CanvasRenderingContext2D,
  item: Exclude<Item, TextItem>,
  images: ImageSource,
  note: string | null
) {
  ctx.save();
  applyFlip(ctx, item);
  trace(ctx, item.shape, item.w, item.h);
  ctx.clip();
  if (item.kind === 'shape') paintFill(ctx, item.fill, item.w, item.h);
  else drawPhoto(ctx, item, images, note);
  if (item.stroke) drawStroke(ctx, item.shape, item.stroke, item.w, item.h);
  ctx.restore();
}

let scratch: HTMLCanvasElement | undefined;

/**
 * Paints the box from (0, 0) to (w, h) on a canvas of its own at full opacity, then draws the
 * result once, with the opacity of `ctx`. The canvas is only as large as the part that shows.
 * `pad` is how far the paint reaches past the box.
 */
function drawAsOne(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  paint: (own: CanvasRenderingContext2D) => void,
  pad = 0
) {
  const { a, b, c, d, e, f } = ctx.getTransform();
  const corners = [
    [-pad, -pad],
    [w + pad, -pad],
    [-pad, h + pad],
    [w + pad, h + pad]
  ] as const;
  const xs = corners.map(([px, py]) => a * px + c * py + e);
  const ys = corners.map(([px, py]) => b * px + d * py + f);
  const x = Math.max(0, Math.floor(Math.min(...xs)));
  const y = Math.max(0, Math.floor(Math.min(...ys)));
  const width = Math.min(ctx.canvas.width, Math.ceil(Math.max(...xs))) - x;
  const height = Math.min(ctx.canvas.height, Math.ceil(Math.max(...ys))) - y;
  if (width <= 0 || height <= 0) return;

  scratch ??= document.createElement('canvas');
  // Setting a size also clears, so only grow, and clear by hand.
  if (scratch.width < width) scratch.width = width;
  if (scratch.height < height) scratch.height = height;
  const own = scratch.getContext('2d')!;
  own.setTransform(1, 0, 0, 1, 0, 0);
  own.clearRect(0, 0, width, height);
  own.setTransform(a, b, c, d, e - x, f - y);
  paint(own);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scratch, 0, 0, width, height, x, y, width, height);
  ctx.restore();
  release(scratch);
}

function trace(ctx: CanvasRenderingContext2D, shape: ShapeSpec, w: number, h: number) {
  ctx.beginPath();
  tracePath(ctx, shape, w, h);
}

/** Inside the edge: twice as wide, and the clip takes away the outer half. */
function drawStroke(
  ctx: CanvasRenderingContext2D,
  shape: ShapeSpec,
  { width, color }: Stroke,
  w: number,
  h: number
) {
  if (width <= 0) return;
  trace(ctx, shape, w, h);
  ctx.lineWidth = width * 2;
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = color;
  ctx.stroke();
}

/**
 * The photo in a frame, and where all of it is in the frame's box, also what the shape hides. `null`
 * while there is none to draw.
 */
export function placedPhoto({ content, w, h }: PhotoItem, images: ImageSource) {
  const image = content && images.get(content.assetId);
  if (!image) return null;
  return { image, box: placeImage(w, h, image.naturalWidth, image.naturalHeight, content) };
}

/**
 * What to draw of a placed photo: the original, or it adjusted, in the size that this context needs.
 * Either one goes into the same box.
 */
export function photoPixels(
  ctx: CanvasRenderingContext2D,
  { id, content, adjust }: PhotoItem,
  images: ImageSource,
  { image, box }: NonNullable<ReturnType<typeof placedPhoto>>
): CanvasImageSource {
  if (!content || !images.adjusted) return image;
  // Also asked when all is zero, so that what was adjusted before is let go. No size matters then.
  let needed = 0;
  if (!isNeutral(adjust)) {
    const { a, b } = ctx.getTransform();
    needed = Math.max(box.w, box.h) * Math.hypot(a, b);
  }
  return images.adjusted(id, content.assetId, image, adjust, needed) ?? image;
}

function drawPhoto(
  ctx: CanvasRenderingContext2D,
  item: PhotoItem,
  images: ImageSource,
  note: string | null
) {
  const placed = placedPhoto(item, images);
  if (placed) {
    const { box } = placed;
    ctx.drawImage(photoPixels(ctx, item, images, placed), box.x, box.y, box.w, box.h);
    return;
  }
  // An empty frame, or one whose photo is on its way or could not be loaded.
  ctx.fillStyle = FRAME_GREY;
  ctx.fillRect(0, 0, item.w, item.h);
  if (note !== null) drawNote(ctx, item, note);
}

/** A picture with a word under it, upright even in a flipped frame. */
function drawNote(ctx: CanvasRenderingContext2D, item: PhotoItem, text: string) {
  const { w, h } = item;
  const unit = Math.min(w, h) / 10;
  applyFlip(ctx, item);
  ctx.translate(w / 2, h / 2);
  ctx.strokeStyle = FRAME_INK;
  ctx.lineWidth = unit / 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.rect(-unit, -unit * 1.8, unit * 2, unit * 1.8);
  ctx.moveTo(-unit, -unit * 0.6);
  ctx.lineTo(-unit * 0.35, -unit * 1.2);
  ctx.lineTo(unit * 0.25, -unit * 0.7);
  ctx.lineTo(unit, -unit * 1.3);
  ctx.stroke();
  ctx.fillStyle = FRAME_INK;
  ctx.font = `${unit}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(text, 0, unit * 0.5);
}
