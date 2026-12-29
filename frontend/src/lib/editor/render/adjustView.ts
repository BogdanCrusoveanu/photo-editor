// How the canvas looks while a photo is adjusted in its frame. The overlay draws it over the whole
// design, so the node of the item itself is hidden for that time. Never exported.

import { Shape } from 'konva/lib/Shape.js';
import { rotatedBounds } from '#lib/doc/geometry.ts';
import { tracePath } from '#lib/doc/shapes.ts';
import type { DesignDoc, PhotoItem } from '#lib/doc/types.ts';
import { applyFlip, drawItem, photoPixels, placedPhoto } from './drawItem.ts';
import type { ImageSource } from './imageCache.ts';

/** How much of the photo shows where its frame hides it. */
const OUTSIDE = 0.35;
const DIM = 'rgb(0 0 0 / 0.5)';
/** White on black, which shows on every photo. The widths are in pixels of the screen. */
const EDGE = [
  { color: DIM, width: 3 },
  { color: '#ffffff', width: 1.5 }
];

type Adjusted = { doc: DesignDoc; photo: PhotoItem };

export const createAdjustView = (read: () => Adjusted | null, images: ImageSource) =>
  new Shape({
    listening: false,
    sceneFunc: (context, shape) => {
      const adjusted = read();
      if (adjusted) draw(context._context, adjusted, images, 1 / shape.getStage()!.scaleX());
    }
  });

/** `pixel` is one of the screen, in design pixels. */
function draw(
  ctx: CanvasRenderingContext2D,
  { doc, photo }: Adjusted,
  images: ImageSource,
  pixel: number
) {
  /** In the box from (0, 0) to (w, h) that the item is drawn into. A path that is traced there stays. */
  const inBox = (paint: () => void) => {
    ctx.save();
    ctx.translate(photo.x, photo.y);
    ctx.rotate((photo.rotation * Math.PI) / 180);
    ctx.translate(-photo.w / 2, -photo.h / 2);
    paint();
    ctx.restore();
  };
  /** The same with the item's flip, as its shape and its photo have it. */
  const inFrame = (paint: () => void) =>
    inBox(() => {
      applyFlip(ctx, photo);
      paint();
    });
  const traceFrame = () => inFrame(() => tracePath(ctx, photo.shape, photo.w, photo.h));
  const traceDesign = () => tracePath(ctx, doc.shape, doc.width, doc.height);

  ctx.beginPath();
  traceDesign();
  ctx.fillStyle = DIM;
  ctx.fill();

  const placed = placedPhoto(photo, images);
  if (placed) {
    const { box } = placed;
    const paint = () =>
      inFrame(() => {
        ctx.globalAlpha = OUTSIDE;
        ctx.drawImage(photoPixels(ctx, photo, images, placed), box.x, box.y, box.w, box.h);
      });

    // Beside the frame. With "evenodd", a shape is a hole in the box around it. The box comes second:
    // an ellipse would be joined to it with a line.
    ctx.save();
    ctx.beginPath();
    traceFrame();
    inFrame(() => ctx.rect(box.x, box.y, box.w, box.h));
    ctx.clip('evenodd');
    paint();
    ctx.restore();

    // In the frame, where that is beside the design.
    const around = rotatedBounds(photo);
    ctx.save();
    ctx.beginPath();
    traceFrame();
    ctx.clip();
    ctx.beginPath();
    traceDesign();
    ctx.rect(around.x, around.y, around.w, around.h);
    ctx.clip('evenodd');
    paint();
    ctx.restore();
  }

  // The item as it always is.
  ctx.save();
  ctx.beginPath();
  traceDesign();
  ctx.clip();
  inBox(() => {
    ctx.globalAlpha = photo.opacity;
    drawItem(ctx, photo, images, true);
  });
  ctx.restore();

  ctx.beginPath();
  traceFrame();
  for (const { color, width } of EDGE) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * pixel;
    ctx.stroke();
  }
}
