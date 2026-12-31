// The edits that put photos into a design and fit them into their frames. `updateItems` checks the
// locks.

import { cellItems } from './collage.ts';
import { createPhoto } from './create.ts';
import {
  MAX_PHOTO_ZOOM,
  movePlacement,
  placeImage,
  toItemBox,
  type PhotoSize,
  type PlacementChange,
  type Point
} from './geometry.ts';
import { addItems, canEdit, canTransform, round, updateItems, type ItemPatch } from './ops.ts';
import type { ShapeChoice } from './presets.ts';
import { pointInShape } from './shapes.ts';
import type { DesignDoc, PhotoItem } from './types.ts';

/** What is known of a photo before it is in a design. Sizes are its own pixels. */
export type NewPhoto = { assetId: string; name: string } & PhotoSize;

export type Spot = {
  /** The centre of the first photo that does not fill anything, in design pixels. */
  at: Point;
  /** The empty frame that takes the first photo. */
  frame: string | null;
  /** The first photo fills the design, behind what has been added since. */
  fills: boolean;
  /** Only the frame takes it. It fills neither the cells of a collage nor the design. */
  onTop?: boolean;
};

/** The largest share of the design that a new photo takes on top of others. */
const SHARE = 0.6;
/** The side of a new empty frame, as a share of the shorter side of the design. */
const FRAME_SHARE = 0.5;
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
export function onDesign({ width, height, shape }: DesignDoc, { x, y }: Point): Point {
  const middle = { x: round(width / 2), y: round(height / 2) };
  for (let way = 0; way < 1; way += 0.05) {
    const px = x + (middle.x - x) * way;
    const py = y + (middle.y - y) * way;
    if (pointInShape(shape, width, height, px, py)) return { x: round(px), y: round(py) };
  }
  return middle;
}

/**
 * Puts the photos into the design: the first into the empty frame that it was dropped on, then into
 * the empty cells of a collage, and the rest on top of each other. The ids are those of their items,
 * in the same order.
 */
export function addPhotos(
  doc: DesignDoc,
  photos: readonly NewPhoto[],
  { at, frame, fills, onTop = false }: Spot
): { doc: DesignDoc; ids: string[] } {
  const [first, ...others] = photos;
  if (!first) return { doc, ids: [] };
  const create = ({ assetId, name }: NewPhoto, place: Partial<PhotoItem>) =>
    createPhoto({ name, content: { ...start, assetId }, ...place });

  let next = doc;
  let loose: readonly NewPhoto[] = photos;
  const ids: string[] = [];
  const isEmpty = doc.items.some(
    (item) => item.id === frame && item.kind === 'photo' && item.content === null
  );
  if (frame !== null && isEmpty) next = replacePhoto(doc, frame, first.assetId);
  if (frame !== null && next !== doc) {
    ids.push(frame);
    loose = others;
  }

  const empty = onTop
    ? []
    : cellItems(next).filter((item) => !item.content && item.visible && canEdit(item));
  for (const cell of empty) {
    const [photo, ...rest] = loose;
    if (!photo) break;
    next = replacePhoto(next, cell.id, photo.assetId);
    ids.push(cell.id);
    loose = rest;
  }

  if (ids.length === 0 && fills && !onTop) {
    const item = create(first, wholeDesign(doc));
    next = addItems(doc, [item], 0);
    ids.push(item.id);
    loose = others;
  }

  const items = loose.map((photo, i) => {
    const centre = onDesign(doc, { x: at.x + i * STEP, y: at.y + i * STEP });
    return create(photo, { ...centre, ...sizeOn(doc, photo) });
  });
  return { doc: addItems(next, items), ids: [...ids, ...items.map((item) => item.id)] };
}

/** Adds a frame that waits for a photo, on top of everything. */
export function addFrame(doc: DesignDoc, at: Point): { doc: DesignDoc; id: string } {
  const side = round(FRAME_SHARE * Math.min(doc.width, doc.height));
  const item = createPhoto({ ...onDesign(doc, at), w: side, h: side });
  return { doc: addItems(doc, [item]), id: item.id };
}

/** Changes one frame, which can be empty. Any other item stays as it is. */
const updateFrame = (doc: DesignDoc, id: string, change: (item: PhotoItem) => ItemPatch) =>
  updateItems(doc, [id], (item) => (item.kind === 'photo' ? change(item) : {}));

type Content = NonNullable<PhotoItem['content']>;

/** Changes how a photo is placed in its frame. */
const place = (
  doc: DesignDoc,
  id: string,
  change: (item: PhotoItem, content: Content) => Partial<Content>
) =>
  updateFrame(doc, id, (item) =>
    item.content ? { content: { ...item.content, ...change(item, item.content) } } : {}
  );

/** Puts another photo into the same frame, in the middle and not zoomed. */
export function replacePhoto(doc: DesignDoc, id: string, assetId: string): DesignDoc {
  return updateFrame(doc, id, (item) => ({
    content: { ...start, fit: item.content?.fit ?? start.fit, assetId }
  }));
}

/**
 * Shows the same photo from another file, such as without its background, so it stays where it is in
 * its frame. Changes nothing if the frame shows another photo than `from` by now.
 */
export const swapPhoto = (doc: DesignDoc, id: string, from: string, to: string): DesignDoc =>
  place(doc, id, (_, content) => (content.assetId === from ? { assetId: to } : {}));

/**
 * Gives a frame or a shape item another shape. A photo keeps its zoom and pan. A shape with one side
 * length makes the item as wide as it is high, so one that is locked in place may not be able to
 * have it.
 */
export function chooseShape(doc: DesignDoc, id: string, { shape, oneSide }: ShapeChoice) {
  return updateItems(doc, [id], (item) => {
    if (item.kind === 'text') return {};
    if (!oneSide || item.w === item.h) return { shape };
    const side = Math.min(item.w, item.h);
    return canTransform(item) ? { shape, w: side, h: side } : {};
  });
}

export const setFit = (doc: DesignDoc, id: string, fit: Content['fit']) =>
  place(doc, id, () => ({ fit }));

/** Puts the photo back into the middle of its frame, not zoomed. */
export const resetPosition = (doc: DesignDoc, id: string) =>
  place(doc, id, () => ({ zoom: start.zoom, panX: start.panX, panY: start.panY }));

/**
 * Zooms the photo and moves it in its frame, as far as it can go. `from` and `to` are points of the
 * design, so the photo follows them on screen, however its frame is turned and flipped.
 */
export function movePhoto(
  doc: DesignDoc,
  id: string,
  size: PhotoSize,
  { scale, from, to }: PlacementChange
): DesignDoc {
  return place(doc, id, (item, content) =>
    movePlacement(item.w, item.h, size, content, {
      scale,
      from: from && toItemBox(item, from),
      to: to && toItemBox(item, to)
    })
  );
}

/**
 * Zooms the photo around the middle of its frame. While its size is not known, it keeps its pan
 * instead, which leaves no gap either.
 */
export function zoomPhoto(doc: DesignDoc, id: string, size: PhotoSize | null, zoom: number) {
  return place(doc, id, ({ w, h }, content) =>
    size
      ? movePlacement(w, h, size, content, { scale: zoom / content.zoom })
      : { zoom: Math.min(MAX_PHOTO_ZOOM, Math.max(1, zoom)) }
  );
}

/** Makes the frame smaller, so that all of the photo shows in it and leaves no gap. */
export function matchRatio(doc: DesignDoc, id: string, { width, height }: PhotoSize): DesignDoc {
  return updateFrame(doc, id, (item) => {
    if (!item.content || !canTransform(item)) return {};
    const { w, h } = placeImage(item.w, item.h, width, height, { ...start, fit: 'contain' });
    return { w, h, content: { ...item.content, ...start } };
  });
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
export const photosIn = (doc: Pick<DesignDoc, 'items'>): string[] =>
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
