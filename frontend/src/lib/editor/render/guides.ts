// The guide lines of a snap, on the overlay. In design pixels, with lines that keep their size on
// screen. Never exported.

import { Shape } from 'konva/lib/Shape.js';
import type { Guide } from '#lib/doc/snap.ts';

/** Half the length of the strokes at the ends of a gap, in CSS pixels. */
const END = 4;

export const createGuides = (read: () => { guides: readonly Guide[]; color: string }) =>
  new Shape({
    listening: false,
    sceneFunc: (context, shape) => {
      const { guides, color } = read();
      if (guides.length > 0) {
        drawGuides(context._context, guides, color, 1 / shape.getStage()!.scaleX());
      }
    }
  });

function drawGuides(
  ctx: CanvasRenderingContext2D,
  guides: readonly Guide[],
  color: string,
  pixel: number
) {
  ctx.lineWidth = pixel;
  ctx.strokeStyle = color;
  ctx.beginPath();
  for (const { kind, axis, at, from, to } of guides) {
    // A point by its place along the guide and across it.
    const line = (a: number, b: number, c: number, d: number) => {
      const upright = (kind === 'line') === (axis === 'x');
      if (upright) {
        ctx.moveTo(b, a);
        ctx.lineTo(d, c);
      } else {
        ctx.moveTo(a, b);
        ctx.lineTo(c, d);
      }
    };
    line(from, at, to, at);
    if (kind === 'gap') {
      line(from, at - END * pixel, from, at + END * pixel);
      line(to, at - END * pixel, to, at + END * pixel);
    }
  }
  ctx.stroke();
}
