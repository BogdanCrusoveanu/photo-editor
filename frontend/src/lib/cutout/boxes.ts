// Boxes in whole image pixels: the crop, and the place of a shape inside it.

export type Box = { x: number; y: number; w: number; h: number };

/** Which edges a drag moves: -1 the left or top one, 1 the right or bottom one. Both 0 moves the box. */
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The smallest box around both. `null` stands for nothing. */
export function union(a: Box | null, b: Box | null): Box | null {
  if (!a || !b) return a ?? b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y
  };
}

/** What lies in both, or `null` if that is nothing. */
export function overlap(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/** The box with `by` more pixels on each side. */
export const grown = ({ x, y, w, h }: Box, by: number): Box => ({
  x: x - by,
  y: y - by,
  w: w + 2 * by,
  h: h + 2 * by
});

/** The largest box with this width per height that fits in `bounds`, in its middle. */
export function centred(bounds: Box, ratio: number | null): Box {
  if (ratio === null) return bounds;
  const w = Math.max(1, Math.round(Math.min(bounds.w, bounds.h * ratio)));
  const h = Math.max(1, Math.round(Math.min(bounds.h, bounds.w / ratio)));
  return {
    x: bounds.x + Math.round((bounds.w - w) / 2),
    y: bounds.y + Math.round((bounds.h - h) / 2),
    w,
    h
  };
}

/** The box, made small enough for `bounds` and then moved into them. */
export function inside(box: Box, bounds: Box, ratio: number | null = null): Box {
  const scale = ratio === null ? 1 : Math.min(1, bounds.w / box.w, bounds.h / box.h);
  const w = clamp(Math.round(box.w * scale), 1, bounds.w);
  const h = clamp(Math.round(box.h * scale), 1, bounds.h);
  return {
    x: clamp(Math.round(box.x), bounds.x, bounds.x + bounds.w - w),
    y: clamp(Math.round(box.y), bounds.y, bounds.y + bounds.h - h),
    w,
    h
  };
}

/**
 * The box after `handle` was dragged by (dx, dy). It stays inside `bounds`. With a `ratio` it keeps
 * that width per height, and the edge across from the handle stays where it is.
 */
export function dragBox(
  box: Box,
  handle: Handle,
  dx: number,
  dy: number,
  bounds: Box,
  ratio: number | null = null
): Box {
  if (handle.x === 0 && handle.y === 0) {
    return inside({ ...box, x: box.x + dx, y: box.y + dy }, bounds);
  }
  // Along one axis: how much room there is, from the point that does not move.
  const axis = (start: number, length: number, side: number, low: number, size: number) => {
    // An edge that is not dragged: with a ratio, the length grows around the middle.
    if (side === 0) {
      const middle = start + length / 2;
      return { fixed: middle, room: 2 * Math.min(middle - low, low + size - middle) };
    }
    const fixed = side > 0 ? start : start + length;
    return { fixed, room: side > 0 ? low + size - fixed : fixed - low };
  };
  const across = axis(box.x, box.w, handle.x, bounds.x, bounds.w);
  const down = axis(box.y, box.h, handle.y, bounds.y, bounds.h);

  // Never below 0: past the opposite edge, a ratio would turn a negative side into a large box.
  let w = Math.max(0, handle.x === 0 ? box.w : box.w + handle.x * dx);
  let h = Math.max(0, handle.y === 0 ? box.h : box.h + handle.y * dy);
  if (ratio !== null) {
    // At a corner, the axis that was dragged further leads.
    const wide = handle.y === 0 || (handle.x !== 0 && w / h > ratio);
    if (wide) h = w / ratio;
    else w = h * ratio;
    const scale = Math.min(1, across.room / w, down.room / h);
    w *= scale;
    h *= scale;
  }
  w = clamp(Math.round(w), 1, Math.max(1, Math.floor(across.room)));
  h = clamp(Math.round(h), 1, Math.max(1, Math.floor(down.room)));
  const place = (fixed: number, length: number, side: number) =>
    Math.round(side > 0 ? fixed : side < 0 ? fixed - length : fixed - length / 2);
  return inside(
    { x: place(across.fixed, w, handle.x), y: place(down.fixed, h, handle.y), w, h },
    bounds
  );
}

export const CROP_RATIOS = [
  { value: 'free', label: 'Free' },
  { value: 'original', label: 'Original' },
  { value: '1:1', label: 'Square 1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' }
] as const;

export type CropRatio = (typeof CROP_RATIOS)[number]['value'];

/** The width per height that the choice stands for, or `null` for any. */
export function cropRatio(choice: CropRatio, image: { width: number; height: number }) {
  if (choice === 'free') return null;
  if (choice === 'original') return image.width / image.height;
  const [w, h] = choice.split(':').map(Number);
  return w! / h!;
}
