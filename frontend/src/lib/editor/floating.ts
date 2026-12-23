// Where the floating bar goes, in CSS pixels of the canvas.

import type { Box, Point } from '#lib/doc/geometry.ts';
import type { Size } from './render/view.ts';

/** Between the bar and the selection: room for the rotation handle. */
const GAP = 44;
const EDGE = 8;

/**
 * The top left corner of the bar: centred above the selection, or below it when there is no room
 * above, and at the top of the canvas when there is room on neither side.
 */
export function barPosition(selection: Box, bar: Size, canvas: Size): Point {
  const clamp = (value: number, room: number) => Math.max(EDGE, Math.min(value, room - EDGE));
  const x = clamp(selection.x + (selection.w - bar.width) / 2, canvas.width - bar.width);
  const above = selection.y - GAP - bar.height;
  const below = selection.y + selection.h + GAP;
  let y = above;
  if (above < EDGE) y = below + bar.height <= canvas.height - EDGE ? below : EDGE;
  return { x, y: clamp(y, canvas.height - bar.height) };
}
