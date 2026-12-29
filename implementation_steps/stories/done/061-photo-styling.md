# 061 · Photo adjustments, borders, shadows

**Needs:** 051, 054 · **Read:** `editor-engine.md § Rendering items`; `document-model.md § Types`
**Files:** `frontend/src/lib/editor/render/{adjust.ts,adjust.worker.ts,shadow.ts}`, `panels/{AdjustSection,ShadowSection}.svelte`

## Goal

Photos can be brightened, recoloured, framed with a border and lifted with a shadow. The original file never changes.

## Build

- `adjustPixels(data, adjust)`: pure function for brightness, contrast, saturation, warmth; leaves transparency alone.
  Runs in a worker. All zero means the original image is used with no work.
- While a slider moves, adjust a copy of at most 1024 px. When it stops, adjust the size needed on screen. Export uses the
  full photo.
- Cache results by photo, values and size, at most 256 MB, oldest out first.
- Border uses `stroke`. Shadow has distance, angle, blur, colour and opacity, stored as x and y, and follows the visible
  edge of transparent PNGs.
- Presets: Original, Bright, Warm, Cool, Black and white, Strong. "Copy look" and "Paste look" for several photos.

## Done when

- [x] Tests: known pixels for each slider at -100, 0 and 100; transparency unchanged
- [x] The slider stays responsive with a 12-megapixel photo
- [x] A shadow looks the same at 25% and 200% zoom and in the export, on a cutout PNG and on a circle photo

## Notes

- Export does not exist yet: shadows were compared by drawing with `drawItem` at 25%, 100% and 200%. 070 awaits `full`.
- A look is the adjustments, border and shadow. Shapes and texts get the shadow section too.
- Also new: `lib/doc/look.ts`, `render/adjusted.ts` (cache and worker queue), `editor/look.svelte.ts` (copied look).
