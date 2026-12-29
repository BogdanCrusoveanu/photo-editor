# 070 · Export as PNG, JPEG or WebP

**Needs:** 050 · **Read:** `editor-engine.md § Export`; `document-model.md § Types`
**Files:** `frontend/src/lib/editor/export/`, `frontend/src/lib/editor/ExportDialog.svelte`

## Goal

Users download exactly what they see, in the size they need. A circle design becomes a round PNG with transparent corners.

## Build

- `renderDoc(doc, scale)` as in the reference. Release the stage and its canvases afterwards.
- Dialog: format (PNG by default), size as 1×, 2×, 3× or an exact width, resulting pixels, quality for JPEG and WebP, file
  name from the design name with forbidden characters removed.
- PNG and WebP stay transparent outside the shape and where the background is transparent. JPEG needs a background: use
  white and say so.
- Write the design's DPI into PNG files (`pHYs` chunk after `IHDR`: pixels per metre = dpi / 0.0254, rounded, with CRC-32),
  so prints get the right size.
- "Copy image" puts a PNG on the clipboard.
- Largest export: 8192 px per side. Browsers, above all iOS Safari, may allow less and then return an empty canvas:
  check for `null` blobs and for a fully blank result, and offer a smaller size.
- If a photo fails to load, stop and name it. Never export with a hole.

## Done when

- [x] Test: a circle design exports with alpha 0 in all four corners and alpha 255 in the centre
- [x] Test: exported pixels match the requested size at 1×, 2× and 750 px width, for odd sizes too
- [x] The DPI chunk is valid (read back in a test), and image viewers open the file
- [x] Handles, guides, checkerboard and hidden items are never in the file
- [x] Every shape item exports as it shows: fill, gradient, stroke, rotated and flipped (from 058)
- [x] A freshly loaded page exports texts with the right font, thickness and outline: `await loadFontsOf(doc.items)` (from 060)

## Notes

- A detached Konva group instead of a stage: one canvas of the output size, not one for each layer too.
- `renderDoc` is in `editor/render/`, the only folder that may import Konva.
- Pixel tests run with `npm run e2e`, which `check.mjs` and CI do not run yet (090).
- Empty frames export grey, as they show; the dialog says so.
