// What the overlay draws besides the handles: outlines, locks and the selection rectangle.
// All in design pixels, with lines and badges that keep their size on screen. Never exported.

import { Shape } from 'konva/lib/Shape.js';
import { cornerPoints, type Point, type RotatedBox } from '#lib/doc/geometry.ts';

export type Marks = {
  /** One for each selected item that shows, where its node is now. */
  items: {
    frame: RotatedBox;
    outline: boolean;
    locked: boolean;
    /** How far its lock is to the side right now, in CSS pixels. */
    shift: number;
  }[];
  /** The item that the layers panel points at. */
  hovered: RotatedBox | null;
  marquee: RotatedBox | null;
  color: string;
  /** What is drawn on top of `color`. */
  ink: string;
};

/** How long a lock shakes, in milliseconds. */
export const SHAKE_MS = 150;

/** How far to the side a lock is that has been shaking for so long: twice to and fro. */
export const shakeShift = (elapsed: number) =>
  elapsed < SHAKE_MS ? 4 * Math.sin((elapsed / SHAKE_MS) * 4 * Math.PI) : 0;

export const createMarks = (read: () => Marks | null) =>
  new Shape({
    listening: false,
    sceneFunc: (context, shape) => {
      const marks = read();
      if (marks) drawMarks(context._context, marks, 1 / shape.getStage()!.scaleX());
    }
  });

function drawMarks(ctx: CanvasRenderingContext2D, marks: Marks, pixel: number) {
  const { items, hovered, marquee, color, ink } = marks;
  ctx.lineWidth = pixel;
  ctx.strokeStyle = color;

  const trace = (points: readonly Point[]) => {
    ctx.beginPath();
    for (const { x, y } of points) ctx.lineTo(x, y);
    ctx.closePath();
  };

  for (const { frame, outline, locked, shift } of items) {
    const corners = cornerPoints(frame);
    if (outline) {
      trace(corners);
      ctx.stroke();
    }
    if (locked) {
      const { x, y } = corners[1];
      drawLock(ctx, { x: x + shift * pixel, y }, pixel, color, ink);
    }
  }

  if (hovered) {
    // Thicker, so that it also shows on what is selected.
    ctx.lineWidth = 2 * pixel;
    trace(cornerPoints(hovered));
    ctx.stroke();
    ctx.lineWidth = pixel;
  }

  if (!marquee) return;
  trace(cornerPoints(marquee));
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.12;
  ctx.fill();
  ctx.restore();
  ctx.stroke();
}

/** A small padlock in a round badge. */
function drawLock(
  ctx: CanvasRenderingContext2D,
  at: Point,
  pixel: number,
  color: string,
  ink: string
) {
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(pixel, pixel);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-2.5, -1);
  ctx.lineTo(-2.5, -3);
  ctx.arc(0, -3, 2.5, Math.PI, 0);
  ctx.lineTo(2.5, -1);
  ctx.stroke();
  ctx.fillRect(-4.5, -1, 9, 6.5);
  ctx.restore();
}
