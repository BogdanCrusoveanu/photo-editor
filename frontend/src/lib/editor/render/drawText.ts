// The letters of a text item, in the box from (0, 0) to (w, h). Lines and places are as a browser
// lays out the same text in an element, which the text editor relies on.

import { layoutText } from '#lib/doc/textLayout.ts';
import type { TextItem } from '#lib/doc/types.ts';
import { cssFont, isFontReady } from '#lib/fonts/registry.ts';

/** How far the letters and their outline can reach past the box. */
export const textOverhang = ({ size, stroke }: TextItem) => (stroke?.width ?? 0) + size / 2;

/** Draws nothing while the font is on its way: another one would jump when it arrives. */
export function drawText(ctx: CanvasRenderingContext2D, item: TextItem) {
  const { font, weight, italic, text, size, lineHeight, align, stroke, color, w } = item;
  if (!isFontReady(font, weight, italic, text)) return;
  ctx.save();
  ctx.font = cssFont(item);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const { lines } = layoutText((line) => ctx.measureText(line).width, item);

  // As in CSS, the letters are in the middle of their line.
  const metrics = ctx.measureText('x');
  const ascent = metrics.fontBoundingBoxAscent ?? size * 0.8;
  const descent = metrics.fontBoundingBoxDescent ?? size * 0.2;
  const height = size * lineHeight;
  const first = (height - ascent - descent) / 2 + ascent;

  const share = align === 'left' ? 0 : align === 'center' ? 0.5 : 1;
  const paint = (draw: (line: string, x: number, y: number) => void) =>
    lines.forEach((line, i) => {
      ctx.direction = line.rtl ? 'rtl' : 'ltr';
      draw(line.text, (w - line.width) * share, first + i * height);
    });

  // All outlines first, so that none lies on the letters of another line.
  if (stroke && stroke.width > 0) {
    // Half of it is covered by the letters, which so do not get thinner.
    ctx.lineWidth = stroke.width * 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke.color;
    paint((line, x, y) => ctx.strokeText(line, x, y));
  }
  ctx.fillStyle = color;
  paint((line, x, y) => ctx.fillText(line, x, y));
  ctx.restore();
}
