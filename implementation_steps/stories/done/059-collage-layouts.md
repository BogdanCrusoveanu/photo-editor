# 059 · Collage layouts

**Needs:** 051, 053 · **Read:** `document-model.md § Types` and `§ Lock rules`
**Files:** `frontend/src/lib/doc/collage.ts`, `frontend/src/lib/editor/panels/CollagePanel.svelte`

## Goal

Users pick a grid, add photos and get a finished collage, with spacing they can change later.

## Build

- A layout is data: `{ id, name, cells: [{ id, x, y, w, h }] }` with values from 0 to 1. Ship 16 layouts for 2 to 9 photos.
- `applyCollage(doc)` computes each cell's frame from layout, `gap` and `padding`. The gap is the same between cells and
  never makes a cell smaller than 4 px. Call it when layout, gap, padding or design size changes.
- Choosing a layout creates one photo item per cell, `lock: 'position'`, with `cell` set. Photos already in the design fill
  the cells from back to front. Extra photos stay as free items on top. Switching layouts keeps photos in cell order.
- Dropping photos on the panel or design fills empty cells first.
- Drag a photo from one cell to another to swap them: only `content` and `adjust` change places.
- Unlocking and moving a cell sets its `cell` to null, so it becomes a free item.
- Sliders for gap, padding and rounded corners of all cells.

## Done when

- [x] Six photos and a six-cell layout make a filled collage in at most three actions
- [x] Changing the gap keeps each photo's zoom and pan and is one undo entry per slider move
- [x] Tests: in every layout the cells stay inside the design and do not overlap, for gap 0 and 100
- [x] A collage in a circle design is clipped to the circle

## Notes

- Also changed: `photos.ts` (fill empty cells), `ops.ts` (a moved cell leaves), `resizeDoc.ts`, `select.ts` (swap).
- Free photos that are locked or hidden do not move into cells.
- A file dropped on the panel needs no code of its own: the editor already takes files dropped anywhere.
