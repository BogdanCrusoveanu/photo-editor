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

- [x] Tests: ring shape with connected on and off, tolerance 0 and 100, a click at the border, a fully even image
- [x] A black logo on white exports with smooth edges and no white fringe on a dark background
- [x] A click on a 4096 × 4096 image takes under 1 s and does not freeze the page

## Notes

- Edge pixels are cleared by how much of the clicked colour is in them, not by a fixed fade, so no white is left in them.
- The button works with any plain colour. It uses the corners of the crop.
- A new click also replaces one that is still being worked out. Undo takes such a click back.
- In Chromium, a click on 4096 × 4096 took 0.45 to 0.9 s, more while the computer is busy. The page itself was busy for up to about 0.3 s at a time.
- Also new: `selector.ts`, `magicWand.svelte.ts`. Also changed: session, history, edges (faster, same result), Workspace, Preview.
