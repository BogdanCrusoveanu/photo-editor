# 080 · PNG creator: paste, crop, size, download

**Needs:** 022, 031 · **Read:** `ui.md § Principles`, `§ Tokens`, `§ Wording`; `document-model.md § Shape path`
**Files:** `frontend/src/routes/(app)/png/`, `frontend/src/lib/cutout/`

## Goal

A page where users paste an image and download it as a clean PNG in the shape and size they want. Removing the
background comes on top in stories 082 to 084.

## Build

- Start: large drop area, "Paste an image (Ctrl+V)", file button, paste button. Paste works anywhere on the page.
- `CutoutSession` (`session.svelte.ts`):
  - `source`: the image as pixels, at most 4096 px on the longest side (larger ones are scaled down, and the page says so).
  - `mask`: one byte per pixel, 255 = keep. Kept apart from the image, so everything can be brought back.
  - `crop`, `shape` (`ShapeSpec | null`), `output { width, height, ratioLocked }`, `trim`, `background` for the preview only.
- History of its own: mask changes store only the changed rectangle before and after, other changes store the values.
  At most 100 steps and 256 MB. Undo and redo as in the editor.
- `compose(session)` (pure pixel function): image, mask, crop, shape with a smooth edge, scaling. Preview and download both
  use it.
- Tools: **Crop** (free or fixed ratio), **Shape** (all shapes, centred or placed by hand), **Trim** empty edges,
  **Size** (exact width and height).
- Preview on checkerboard, white, black or a colour, with zoom and pan.
- Name field in the top bar, filled with the file name, or "PNG 2026-12-22 10.15" for a pasted image. It becomes the name of
  the downloaded file, without characters that file systems forbid.
- Actions: **Download PNG** and **Copy**. Saving to the library is story 086.

## Done when

- [x] Paste a JPEG, choose Circle, set 512 × 512, download: a round 512 px PNG with transparent corners
- [x] A transparent PNG goes through unchanged when no tool is used
- [x] `trim` keeps every pixel that is not fully transparent; a fully empty image is handled with a message
- [x] 50 random operations undone one by one give the start state (test)

## Notes

- A PNG that no tool touched is downloaded as the original file: a canvas would round its see-through colours.
- The session also keeps `shapeRatio` and `placement` (a circle is an ellipse with equal sides).
- Pasting over an open image replaces it, and a message offers Undo.
