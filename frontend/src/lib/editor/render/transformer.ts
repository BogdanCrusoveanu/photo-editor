// The resize and rotate handles around the selection. They keep their size on screen at every zoom.

import { Transformer } from 'konva/lib/shapes/Transformer.js';
import { MAX_SIZE, MIN_SIZE } from '#lib/doc/textItems.ts';
import type { Item } from '#lib/doc/types.ts';

/** The smallest side of an item, in design pixels. */
export const MIN_SIDE = 4;
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const ALL_ANCHORS = [...CORNERS, 'top-center', 'middle-right', 'bottom-center', 'middle-left'];

/** The box of the handles, in screen pixels: the top left corner, and the rotation in radians. */
export type Frame = { x: number; y: number; width: number; height: number; rotation: number };

export type Limits = {
  /** The handle being dragged, such as `top-left`. */
  anchor: string;
  minWidth: number;
  minHeight: number;
  maxWidth?: number;
  maxHeight?: number;
  /** Resizing from the centre. */
  centred: boolean;
};

/**
 * Keeps a resize inside its limits, and from going through to the other side. The edge across
 * from the dragged handle stays where it is, and a resize that keeps the ratio goes on keeping it.
 */
export function limitFrame(old: Frame, next: Frame, limits: Limits): Frame {
  const { anchor, minWidth, minHeight, centred } = limits;
  const { maxWidth = Infinity, maxHeight = Infinity } = limits;
  // Half a thousandth of a pixel is rounding, not a change that is too small or too large.
  const small = next.width < minWidth - 0.0005 || next.height < minHeight - 0.0005;
  const large = next.width > maxWidth + 0.0005 || next.height > maxHeight + 0.0005;
  if (!small && !large) return next;

  let width = Math.min(maxWidth, Math.max(minWidth, next.width));
  let height = Math.min(maxHeight, Math.max(minHeight, next.height));
  const ratio = Math.abs(next.width / old.width) - Math.abs(next.height / old.height);
  if (CORNERS.includes(anchor) && Math.abs(ratio) < 1e-6) {
    const scale = small
      ? Math.max(minWidth / old.width, minHeight / old.height)
      : Math.min(maxWidth / old.width, maxHeight / old.height);
    width = old.width * scale;
    height = old.height * scale;
  }

  // How far the top left corner moves along the box's own axes.
  const share = (near: string, far: string) =>
    centred ? 0.5 : anchor.includes(near) ? 1 : anchor.includes(far) ? 0 : 0.5;
  const dx = (next.width - width) * share('left', 'right');
  const dy = (next.height - height) * share('top', 'bottom');
  const cos = Math.cos(next.rotation);
  const sin = Math.sin(next.rotation);
  return {
    x: next.x + dx * cos - dy * sin,
    y: next.y + dx * sin + dy * cos,
    width,
    height,
    rotation: next.rotation
  };
}

/**
 * Konva ignores a step that makes the box thinner than one screen pixel, before it asks for a limit.
 * That would stop a resize early on a design that is zoomed out, or on the way past the other edge.
 * So Konva gets to see a size that it accepts, and the frame it then uses is worked out here.
 */
export class Handles extends Transformer {
  /** Called with the box now and the next one, and says what the next one becomes. */
  limit: (old: Frame, next: Frame) => Frame = (_, next) => next;
  private frame: Frame | null = null;

  constructor(config?: ConstructorParameters<typeof Transformer>[0]) {
    super(config);
    this.boundBoxFunc((_, next) => this.frame ?? next);
  }

  override _fitNodesInto(next: Frame, event?: unknown, projected?: boolean) {
    this.frame = this.limit(this._getNodeRect(), next);
    const accepted = { width: Math.max(1, next.width), height: Math.max(1, next.height) };
    super._fitNodesInto({ ...next, ...accepted }, event, projected);
  }
}

export function createTransformer() {
  return new Handles({
    // Shift frees the ratio of a corner, and snaps a rotation to 15 degrees.
    shiftBehavior: 'inverted',
    flipEnabled: false,
    ignoreStroke: true,
    anchorSize: 10,
    anchorCornerRadius: 2,
    rotateAnchorOffset: 28
  });
}

/**
 * Items that are not square to the box would be skewed by a resize of one side, or by a free
 * resize of a corner, so several of those only scale evenly. The same when one of several is a
 * text, whose letters cannot be stretched.
 */
export function scalesEvenlyOnly(items: readonly Item[]) {
  return items.length > 1 && items.some((item) => item.kind === 'text' || item.rotation % 90 !== 0);
}

/** A text has no handles for its height, which follows from its lines. */
const TEXT_ANCHORS = [...CORNERS, 'middle-right', 'middle-left'];

export function setAnchors(transformer: Transformer, items: readonly Item[]) {
  const text = items.length === 1 && items[0]!.kind === 'text';
  const all = text ? TEXT_ANCHORS : ALL_ANCHORS;
  transformer.enabledAnchors(scalesEvenlyOnly(items) ? CORNERS : all);
}

/** The smallest the box may get, so that no item in it goes under the minimum side. */
export function minimumFrame(size: { width: number; height: number }, items: readonly Item[]) {
  // The box of several items is upright, so one on its side has its height along the box's width.
  const sides = items.map((item) =>
    items.length > 1 && Math.abs(item.rotation % 180) === 90 ? { w: item.h, h: item.w } : item
  );
  return {
    minWidth: size.width * Math.max(...sides.map(({ w }) => MIN_SIDE / w)),
    minHeight: size.height * Math.max(...sides.map(({ h }) => MIN_SIDE / h))
  };
}

/**
 * The limits of a resize by one handle. A corner also scales the letters of texts, which have a
 * smallest and a largest size.
 */
export function frameLimits(
  size: { width: number; height: number },
  items: readonly Item[],
  anchor: string
) {
  const min = minimumFrame(size, items);
  const sizes = items.flatMap((item) => (item.kind === 'text' ? [item.size] : []));
  if (!CORNERS.includes(anchor) || sizes.length === 0) return min;
  const smallest = MIN_SIZE / Math.min(...sizes);
  const largest = MAX_SIZE / Math.max(...sizes);
  return {
    minWidth: Math.max(min.minWidth, size.width * smallest),
    minHeight: Math.max(min.minHeight, size.height * smallest),
    maxWidth: size.width * largest,
    maxHeight: size.height * largest
  };
}
