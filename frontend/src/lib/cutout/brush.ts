// The erase and restore brush. It changes the mask only, so the photo itself is never lost.

import { union, type Box } from './boxes.ts';

export const MIN_BRUSH = 1;
export const MAX_BRUSH = 500;

export type BrushMode = 'erase' | 'restore';

export type Brush = {
  /** How wide it is, in pixels of the image. */
  size: number;
  /** 0 fades from the middle outwards, 100 has a clear edge. */
  hardness: number;
  mode: BrushMode;
};

/** One byte per pixel, 255 = keep. */
export type Mask = { width: number; height: number; data: Uint8Array };

/** In pixels of the image. The middle of the first pixel is (0.5, 0.5). */
export type Point = { x: number; y: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** One size smaller or larger: 1 px for a small brush, about a tenth for a large one. */
export function nextSize(size: number, direction: -1 | 1): number {
  const step = Math.max(1, Math.round(size / 10));
  return clamp(size + direction * step, MIN_BRUSH, MAX_BRUSH);
}

/**
 * A stroke that is being painted. It remembers how strongly each pixel was hit, so going over the
 * same place again adds nothing.
 */
export class Stroke {
  /** The mask as it was before the stroke. */
  readonly before: Uint8Array;
  /** Everything changed so far. */
  box: Box | null = null;
  /** How many more pixels are not fully kept than before the stroke. */
  removed = 0;
  readonly #mask: Mask;
  readonly #brush: Brush;
  /** How strongly each pixel was hit, 255 = fully. */
  readonly #hit: Uint8Array;
  #last: Point | null = null;

  constructor(mask: Mask, brush: Brush) {
    this.#mask = mask;
    this.#brush = brush;
    this.before = mask.data.slice();
    this.#hit = new Uint8Array(mask.data.length);
  }

  /** Paints on to these points. Returns the smallest box around the pixels that changed. */
  add(points: Iterable<Point>): Box | null {
    let changed: Box | null = null;
    for (let point of points) {
      // Between pixels, the smallest brush would only half hit each of them.
      if (this.#brush.size < 2)
        point = { x: Math.floor(point.x) + 0.5, y: Math.floor(point.y) + 0.5 };
      changed = union(changed, this.#line(this.#last ?? point, point));
      this.#last = point;
    }
    this.box = union(this.box, changed);
    return changed;
  }

  /** Everything near the line from `a` to `b`, which has round ends. */
  #line(a: Point, b: Point): Box | null {
    const { width, height, data } = this.#mask;
    const hit = this.#hit;
    const erase = this.#brush.mode === 'erase';
    const radius = this.#brush.size / 2;
    // Even a hard edge fades over one pixel, or it would have steps.
    const outer = radius + 0.5;
    const inner = Math.max(0, Math.min((radius * this.#brush.hardness) / 100, radius - 0.5));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;

    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;
    const lastRow = Math.min(height - 1, Math.floor(Math.max(a.y, b.y) + outer));
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - outer)); y <= lastRow; y++) {
      const cy = y + 0.5;
      // Only the part of the line that is near this row, so a long one does not visit its whole box.
      let from = 0;
      let to = 1;
      if (dy !== 0) {
        const t1 = (cy - outer - a.y) / dy;
        const t2 = (cy + outer - a.y) / dy;
        from = clamp(Math.min(t1, t2), 0, 1);
        to = clamp(Math.max(t1, t2), 0, 1);
      }
      const x1 = a.x + from * dx;
      const x2 = a.x + to * dx;
      const lastX = Math.min(width - 1, Math.floor(Math.max(x1, x2) + outer));
      for (let x = Math.max(0, Math.floor(Math.min(x1, x2) - outer)); x <= lastX; x++) {
        const i = y * width + x;
        const old = hit[i]!;
        if (old === 255) continue;
        const px = x + 0.5 - a.x;
        const py = cy - a.y;
        const t = length2 === 0 ? 0 : clamp((px * dx + py * dy) / length2, 0, 1);
        const ex = px - t * dx;
        const ey = py - t * dy;
        const distance2 = ex * ex + ey * ey;
        if (distance2 >= outer * outer) continue;
        let strength = 255;
        if (distance2 > inner * inner) {
          const part = (Math.sqrt(distance2) - inner) / (outer - inner);
          strength = Math.round(255 * (1 - part * part * (3 - 2 * part)));
        }
        if (strength <= old) continue;
        hit[i] = strength;

        const was = this.before[i]!;
        const next = erase
          ? Math.round((was * (255 - strength)) / 255)
          : was + Math.round(((255 - was) * strength) / 255);
        const now = data[i]!;
        if (next === now) continue;
        this.removed += (next < 255 ? 1 : 0) - (now < 255 ? 1 : 0);
        data[i] = next;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
    if (right < 0) return null;
    return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  }
}

/** A whole stroke at once. Returns the smallest box around the pixels that changed. */
export function strokeMask(mask: Mask, points: Iterable<Point>, brush: Brush): Box | null {
  return new Stroke(mask, brush).add(points);
}
