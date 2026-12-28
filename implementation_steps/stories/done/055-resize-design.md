# 055 · Change the design's size and shape

**Needs:** 054 · **Read:** `document-model.md § Types` and `§ Shape path`
**Files:** `frontend/src/lib/doc/resizeDoc.ts`, `frontend/src/lib/editor/panels/DesignSection.svelte`

## Goal

Size, shape and background can change at any time without rebuilding the design.

## Build

- Design section: shape picker, width, height, unit, DPI, presets from story 033, background (transparent, colour, gradient).
- Size change with two modes: **Keep items as they are** (their distance to the centre stays) and **Scale items with the
  design** (factor = smaller of the two ratios; also scales text size, strokes and shadows).
- Items that exactly fill the design keep filling it in both modes.
- Locked items take part: this changes the design, not the item.
- Choosing Square or Circle makes both sides equal to the shorter one and sets `lockRatio`.

## Done when

- [x] Tests: 1000 × 1000 to 500 × 500 with scaling halves everything, and doubling back gives the start values
- [x] Rectangle to circle and undo restores size, shape and items exactly
- [x] A photo that fills the design still fills it afterwards

## Notes

- The shape buttons moved to `ShapePicker.svelte`, shared with the photo section; `sliding` takes any value type.
- `StageController` keeps the design's middle in place on screen when its size changes.
- The undo test is in `editor/resizeDesign.test.ts`, as `lib/doc` may not import the editor.
- Scale mode also scales the collage gap and padding.
