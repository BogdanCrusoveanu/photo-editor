# 033 · New design: shape and dimensions

**Needs:** 032 · **Read:** `document-model.md § Types` and `§ Shape path`; `ui.md`
**Files:** `frontend/src/lib/newdesign/`, `frontend/src/lib/doc/presets.ts`

## Goal

Users start a design by choosing a shape and its exact size.

## Build

- Dialog with a live preview of the shape in its real proportions, and three parts:
  1. **Shape**: Square, Circle, Rectangle, Rounded, Oval, Triangle, Hexagon, Star, Heart.
  2. **Size**: width, height, unit (px, cm, mm, inch), DPI (shown for physical units, default 300), ratio lock.
     Square and Circle keep one side length. Always show the resulting pixels.
  3. **Presets**: square post 1080 × 1080, story 1080 × 1920, wide 1920 × 1080, profile circle 800, A4 at 300 DPI
     2480 × 3508, photo 10 × 15 cm at 300 DPI 1181 × 1772, round sticker 5 cm.
- **Background**: transparent (default for every shape except rectangle and square), white, or a colour.
- Remember the last choice in `localStorage`.
- "Create design" saves it, then opens `/design/{id}`.

## Done when

- [x] 5 cm circle at 300 DPI creates a 591 × 591 px design with `ellipse` and `lockRatio: true`
- [x] Switching between Circle and Oval keeps the width and changes only what must change
- [x] Sizes outside 16 to 8000 px show the limit next to the field and block "Create design"
- [x] Unit conversion and presets have tests

## Notes

- Also touched: the dashboard (opens the dialog, `createDesign` takes the document), `ShapeDrawing` (fill) and
  `NumberField` (an `error` text).
- A4, photo and sticker presets switch to mm or cm at 300 DPI; the pixels are the ones listed.
