# 084 · Remove a colour with one click

**Needs:** 083 · **Read:** nothing else · **Files:** `frontend/src/lib/cutout/{wand.ts,cutout.worker.ts,WandTool.svelte}`

## Goal

Plain backgrounds, such as a logo on white, disappear with one click, without AI.

## Build

- `floodSelect(pixels, w, h, x, y, { tolerance, contiguous })` (pure): scanline fill without recursion. Colour distance in
  OKLab, tolerance 0 to 100. **Connected area only** on by default; off removes the colour everywhere.
- Soft edge: pixels just past the tolerance become partly transparent instead of leaving a hard step.
- Click removes, Alt+click or the Restore switch brings the area back. Moving the tolerance slider right after a click
  repeats that click with the new value, still as one undo step.
- Runs in a worker, latest request wins.
- "Remove white background" button: the same from all four corners, if they have nearly the same colour.

## Done when

- [ ] Tests: ring shape with connected on and off, tolerance 0 and 100, a click at the border, a fully even image
- [ ] A black logo on white exports with smooth edges and no white fringe on a dark background
- [ ] A click on a 4096 × 4096 image takes under 1 s and does not freeze the page
