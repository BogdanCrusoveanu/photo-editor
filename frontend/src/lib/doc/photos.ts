// The edits that put photos into a design. `updateItems` checks the locks.

import { createPhoto } from './create.ts';
import type { Point } from './geometry.ts';
import { addItems, canTransform, round, updateItems } from './ops.ts';
import { pointInShape } from './shapes.ts';
import type { DesignDoc, PhotoItem } from './types.ts';

/** What is known of a photo before it is in a design. Sizes are its own pixels. */
export type NewPhoto = { assetId: string; name: string; width: number; height: number };

export type Spot = {
  /** The centre of the first photo that does not fill anything, in design pixels. */
  at: Point;
  /** The empty frame that takes the first photo. */
  frame: string | null;
  /** The first photo fills the design, behind what has been added since. */
  fills: boolean;
};

/** The largest share of the design that a new photo takes on top of others. */
const SHARE = 0.6;
/** Between photos that are added together, in design pixels. */
const STEP = 24;

const start = { fit: 'cover', zoom: 1, panX: 0, panY: 0 } as const;

const wholeDesign = ({ width, height }: DesignDoc) => ({
  x: round(width / 2),
  y: round(height / 2),
  w: width,
  h: height
});

/** The photo's own size, made smaller if that is more than its share. */
function sizeOn(doc: DesignDoc, { width, height }: NewPhoto) {
  const scale = Math.min(1, (SHARE * doc.width) / width, (SHARE * doc.height) / height);
  return { w: Math.max(4, round(width * scale)), h: Math.max(4, round(height * scale)) };
}

/** The point, or if nothing would show there, the first one on the way to the middle that does. */
function onDesign({ width, height, shape }: DesignDoc, { x, y }: Point): Point {
  const middle = { x: round(width / 2), y: round(height / 2) };
  for (let way = 0; way < 1; way += 0.05) {
    const px = x + (middle.x - x) * way;
    const py = y + (middle.y - y) * way;
    if (pointInShape(shape, width, height, px, py)) return { x: round(px), y: round(py) };
  }
  return middle;
}

/** Adds the photos on top of each other. The ids are those of their items, in the same order. */
export function addPhotos(
  doc: DesignDoc,
  photos: readonly NewPhoto[],
  { at, frame, fills }: Spot
): { doc: DesignDoc; ids: string[] } {
  const [first, ...others] = photos;
  if (!first) return { doc, ids: [] };
  const create = ({ assetId, name }: NewPhoto, place: Partial<PhotoItem>) =>
    createPhoto({ name, content: { ...start, assetId }, ...place });

  let next = doc;
  let loose = others;
  const ids: string[] = [];
  const isEmpty = doc.items.some(
    (item) => item.id === frame && item.kind === 'photo' && item.content === null
  );
  if (frame !== null && isEmpty) next = replacePhoto(doc, frame, first.assetId);
  if (frame !== null && next !== doc) {
    ids.push(frame);
  } else if (fills) {
    const item = create(first, wholeDesign(doc));
    next = addItems(doc, [item], 0);
    ids.push(item.id);
  } else {
    loose = [first, ...others];
  }

  const items = loose.map((photo, i) => {
    const centre = onDesign(doc, { x: at.x + i * STEP, y: at.y + i * STEP });
    return create(photo, { ...centre, ...sizeOn(doc, photo) });
  });
  return { doc: addItems(next, items), ids: [...ids, ...items.map((item) => item.id)] };
}

/** Puts another photo into the same frame, in the middle and not zoomed. */
export function replacePhoto(doc: DesignDoc, id: string, assetId: string): DesignDoc {
  return updateItems(doc, [id], (item) =>
    item.kind === 'photo'
      ? { content: { ...start, fit: item.content?.fit ?? start.fit, assetId } }
      : {}
  );
}

/** Makes the photo's frame as large as the design. */
export function fillDesign(doc: DesignDoc, id: string): DesignDoc {
  return updateItems(doc, [id], (item) =>
    item.kind === 'photo' && item.content && canTransform(item)
      ? { ...wholeDesign(doc), rotation: 0, content: { ...item.content, fit: 'cover' } }
      : {}
  );
}

/** The photos that the design shows, by their asset ids. */
export const photosIn = (doc: DesignDoc): string[] =>
  doc.items.flatMap((item) => (item.kind === 'photo' && item.content ? item.content.assetId : []));

/** What is left when a photo is deleted for good: empty frames, whatever their lock. */
export function withoutPhoto(doc: DesignDoc, assetId: string): DesignDoc {
  const shows = (item: DesignDoc['items'][number]) =>
    item.kind === 'photo' && item.content?.assetId === assetId;
  if (!doc.items.some(shows)) return doc;
  return {
    ...doc,
    items: doc.items.map((item) => (shows(item) ? ({ ...item, content: null } as PhotoItem) : item))
  };
}
