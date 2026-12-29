# Document model

A design is one JSON document. TypeScript owns its shape (`frontend/src/lib/doc/`). The server checks only size, version,
dimensions and that every `assetId` belongs to the user.

## Types

```ts
export const DOC_VERSION = 1;

export type ShapeSpec =
  | { kind: 'rect'; radius: number }                  // 0..1, share of half the shorter side
  | { kind: 'ellipse' }
  | { kind: 'polygon'; sides: number }                // 3..12
  | { kind: 'star'; points: number; inner: number }   // 3..12, 0.1..0.9
  | { kind: 'heart' };

export type Fill =
  | { kind: 'none' }                                  // transparent
  | { kind: 'solid'; color: string }                  // '#rrggbb' or '#rrggbbaa'
  | { kind: 'linear'; angle: number; from: string; to: string }; // degrees as in CSS: 0 up, 90 right

export type Stroke = { width: number; color: string };            // drawn inside the edge
export type Shadow = { x: number; y: number; blur: number; color: string };
export type Lock = 'none' | 'position' | 'all';

interface ItemBase {
  id: string;
  name: string;                                       // at most 120 characters, a longer one is cut
  x: number; y: number;                               // CENTRE of the item, in design pixels
  w: number; h: number;                               // size before rotation, at least 4
  rotation: number;                                   // degrees clockwise, -180 < r <= 180
  opacity: number;                                    // 0..1
  visible: boolean; lock: Lock; flipX: boolean; flipY: boolean;
  groupId: string | null;
}

export interface PhotoItem extends ItemBase {
  kind: 'photo';
  shape: ShapeSpec;
  content: { assetId: string; fit: 'cover' | 'contain'; zoom: number; panX: number; panY: number } | null; // null = empty frame
  adjust: { brightness: number; contrast: number; saturation: number; warmth: number };   // each -100..100
  stroke: Stroke | null; shadow: Shadow | null;
  cell: string | null;                                // collage cell id
}

export interface ShapeItem extends ItemBase { kind: 'shape'; shape: ShapeSpec; fill: Fill; stroke: Stroke | null; shadow: Shadow | null }

export interface TextItem extends ItemBase {
  kind: 'text'; text: string;
  font: { source: 'builtin' | 'own'; family: string };  // by name, so adding a deleted font again repairs the design
  size: number;                                       // pixels, 4..2000
  weight: number;                                     // thickness, 100..900
  italic: boolean; align: 'left' | 'center' | 'right'; lineHeight: number;
  color: string;
  stroke: Stroke | null;                              // outline around the letters, drawn behind them
  shadow: Shadow | null;
}

export type Item = PhotoItem | ShapeItem | TextItem;

export interface DesignDoc {
  version: 1;
  width: number; height: number;                      // design pixels, 16..8000
  dpi: number;                                        // only for cm, mm, inch and export metadata
  shape: ShapeSpec;                                   // everything is clipped to it
  lockRatio: boolean;                                 // true for square and circle
  background: Fill;
  collage: { layoutId: string; gap: number; padding: number } | null;
  items: Item[];                                      // index 0 is at the back
}
```

A circle is `ellipse` with `w === h`, a square is `rect` with `w === h`. Both use `lockRatio: true`.

## Rules

- Documents are immutable. An edit returns a new document and reuses every item it did not touch.
- Edits are pure functions in `lib/doc/ops.ts`, in `photos.ts` for where photos go, and in
  `resizeDoc.ts` for the design itself, `groups.ts` for groups, `shapeItems.ts` for shape items, `textItems.ts` for texts, `collage.ts` for collages, `look.ts` for adjustments, borders and shadows: `(doc, ...args) => doc`. If nothing changed, return the same object.
- `flipX` and `flipY` mirror the whole item: its shape, fill and photo.
- Ids come from `crypto.randomUUID()`.
- Edits round `x`, `y`, `w`, `h` and `rotation` to 0.01.
- `parseDoc(unknown)` validates with zod and upgrades old versions step by step (`migrations[from]`).
  A version newer than `DOC_VERSION` is an error with a clear message.

## Shape path

`tracePath(ctx, shape, w, h)` draws into the box from (0, 0) to (w, h). Every shape touches all four sides of the box.

- Rect: corner radius in pixels is `radius * min(w, h) / 2`. So `radius: 1` on a square is a circle.
- Polygon and star: place points on a unit circle starting at the top, then stretch their bounding box to the full box.
- Heart, in a unit box: start (.5,.25), curves `(.5,.1 .35,0 .25,0)`, `(.1,0 0,.12 0,.3)`, `(0,.6 .35,.8 .5,1)`, then the
  mirror image back to the start.

`pointInShape(shape, w, h, px, py)` gives the same answer without a canvas. Use it in tests.

## Placing a photo in its frame

```ts
const scale = (fit === 'cover' ? Math.max : Math.min)(frameW / imgW, frameH / imgH) * zoom;   // zoom 1..10
const w = imgW * scale, h = imgH * scale;
const x = (frameW - w) / 2 + panX * Math.abs(w - frameW) / 2;    // pan -1..1
const y = (frameH - h) / 2 + panY * Math.abs(h - frameH) / 2;
```

With `cover` a frame can never show a gap, and pan keeps its meaning when the frame is resized. `movePlacement` goes the
other way, from a drag or a zoom at a point to zoom and pan. Pan stays as it is on an axis where the photo has no room.

Frame 200 × 200, image 400 × 200:

| fit | zoom | panX | panY | w | h | x | y |
|---|---|---|---|---|---|---|---|
| cover | 1 | 0 | 0 | 400 | 200 | -100 | 0 |
| cover | 1 | 1 | 0 | 400 | 200 | 0 | 0 |
| cover | 2 | 0 | -1 | 800 | 400 | -300 | -200 |
| contain | 1 | 0 | 0 | 200 | 100 | 0 | 50 |

## Collage

A cell is a photo item with `cell` set, locked in place. The layouts are data in `collage.ts`, in shares of the design.
`applyCollage` computes the frames from the layout, `gap` and `padding`, both in design pixels, also for locked cells.
A gap or padding that would make a cell smaller than 4 px counts as the largest one that does not; the document keeps
the chosen number. `updateItems` sets `cell` to null when it changes a cell's geometry, so that it becomes a free item.

## Lock rules

| Action | `none` | `position` | `all` |
|---|---|---|---|
| Select on the canvas | yes | yes | no, only in the layers panel |
| Move, resize, rotate, align, nudge | yes | no | no |
| Change photo, fit, shape, colour, text, opacity | yes | yes | no |
| Reorder, rename, hide | yes | yes | yes |
| Delete, cut | yes | no | no |
| Unlock | – | yes | yes |

Square and Circle resize a frame that is not square, so with `position` such a frame does not take them.
Check locks in `ops.ts`, not in the interface, so no route around them exists.
When a selection mixes locked and unlocked items, the action applies to the unlocked ones.
The lock button (`toggleLock`) gives the unlocked ones `position` first and leaves `all` as it is. Once nothing in the
selection is unlocked, it unlocks everything.

## Groups

`groupId` is flat: no groups inside groups. Clicking one member selects all; double-click selects one member,
and Escape goes back to the group. Members are kept next to each other in `items`. A group with one member left
is dissolved.

- A whole group moves past other items as one, and they past it. Some of its members reorder only within it.
- Alignment and distribution take a whole group as one box.
- Hidden members move, resize and rotate with their group. Locked ones stay, also in a moving group.
