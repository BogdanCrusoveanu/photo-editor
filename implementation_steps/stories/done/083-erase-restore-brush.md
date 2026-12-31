# 083 · Erase and restore brush

**Needs:** 080 · **Read:** `shortcuts.md § Keyboard` (PNG creator)
**Files:** `frontend/src/lib/cutout/{brush.ts,BrushTool.svelte}`

## Goal

Users can correct a cutout by hand: rub parts away, or paint them back.

## Build

- `strokeMask(mask, points, { size, hardness, mode })` (pure): changes only the mask, returns the changed rectangle. Points
  are joined without gaps at any speed. Going over the same place within one stroke does not make it stronger.
- Size 1 to 500 px of the image, hardness 0 to 100%. A circle at the pointer shows the size at every zoom.
- Erase and restore as two clear buttons; Alt switches while held.
- Use `getCoalescedEvents()` for smooth lines, and redraw only the changed rectangle.
- "Show removed parts": overlay in red at 40%, to see what restoring would bring back.
- One finger paints, two fingers zoom and pan. One stroke is one undo step.

## Done when

- [x] Tests: fast stroke has no gaps; restoring an erased area gives the exact original pixels; the changed rectangle is correct
      at the image edge
- [x] Painting on a 4096 px image follows the pointer without visible delay
- [x] Works with mouse, pen and touch

## Notes

- While the brush is on, the preview shows the crop without shape, size and trim, so that each pixel is one of the image.
- `strokeMask` paints a whole stroke; the page uses the class `Stroke` behind it, which takes points as they come.
- After a stroke or its undo, the edge settings and the fringe are worked out again around the change only, with the same result (test).
- In Chromium a 4096 × 4096 image with a 205 px brush took about 22 ms per frame, waiting for the screen included. The first dab on an image takes longer, about 0.15 s.
- Pen and touch were tested with events that Chromium simulates, not on a device. Also changed: session, compose, edges, boxes, files, Workspace, Preview.
