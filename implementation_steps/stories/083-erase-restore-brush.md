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

- [ ] Tests: fast stroke has no gaps; restoring an erased area gives the exact original pixels; the changed rectangle is correct
      at the image edge
- [ ] Painting on a 4096 px image follows the pointer without visible delay
- [ ] Works with mouse, pen and touch
