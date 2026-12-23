# 041 · Canvas, zoom and design shape

**Needs:** 040 · **Read:** `editor-engine.md § Canvas`, `§ Rendering items`, `§ Images`; `document-model.md § Shape path` and
`§ Placing a photo in its frame`
**Files:** `frontend/src/lib/editor/render/`, `frontend/src/lib/editor/Canvas.svelte`

## Goal

Any design is drawn correctly, clipped to its circle, square or other shape, and can be zoomed and moved around.

## Build

- `drawItem.ts` for photo and shape items: shape path, fill, clipped image, flip, stroke. Draw the stroke inside the edge:
  clip to the shape and stroke with double width. Text comes in story 060, `adjust` and `shadow` in 061.
- `StageController`: owns the Konva stage and its three layers, `syncItems`, and `destroy()`. `Canvas.svelte` only creates
  it, passes changes on through `$effect`, and reports size changes from a `ResizeObserver`.
- Clip the content group to the design shape. Transparent backgrounds show the checkerboard, drawn outside the content
  layer so it is never exported.
- View: fit on open with 48 px margin, zoom at the pointer, limits 5% to 1600%, keep part of the design visible.
- `ImageCache` with loading, failed and ready states.
- Redraw when the device pixel ratio changes (window moved to another screen).

## Done when

- [x] A test page shows every design shape with a photo in every frame shape, rotated and flipped, with correct clipping
- [x] Changing one item out of 200 updates one Konva node (test with a counter)
- [x] Zooming keeps the point under the pointer in place, within 1 px
- [x] Opening and closing the editor 20 times leaves no Konva stage behind (`Konva.stages.length`)

## Notes

- A fourth layer, `underlay`, holds the checkerboard: it must be behind the content and never exported.
- Wheel pan, Mod+wheel zoom and middle-button drag are in `StageController`; story 046 refines them, 045 adds Space.
- The test page is `/dev/canvas` (no sign-in). Text items are not drawn until story 060.
