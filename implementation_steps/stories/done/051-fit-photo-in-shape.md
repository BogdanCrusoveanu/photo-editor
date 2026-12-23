# 051 · Fit a photo inside any shape

**Needs:** 050 · **Read:** `document-model.md § Shape path` and `§ Placing a photo in its frame`; `ui.md § Components`
**Files:** `frontend/src/lib/editor/tools/adjustPhoto.ts`, `frontend/src/lib/editor/panels/PhotoSection.svelte`

## Goal

Any photo can be put into a circle, square, heart or other shape, and moved and zoomed inside it.

## Build

- Shape picker for the selected photo: Square, Circle, Rectangle, Rounded, Oval, Triangle, Hexagon, Star, Heart. Square and
  Circle set the frame to its shorter side; the others keep the frame size.
- Sliders where they apply: corner radius, sides, points, inner size.
- Fit: **Fill** (`cover`), **Fit** (`contain`), **Reset position**. **Match photo ratio** changes the frame so the whole
  photo shows without gaps.
- Adjust mode (double-click, Enter, or "Adjust photo"): the frame stays, the full photo shows at 35% opacity outside it,
  the rest of the design is dimmed. Drag moves the photo, wheel, pinch or slider zooms 1 to 10. Dragging respects the
  item's rotation and flip. Enter or a click outside finishes, Escape cancels. All of it is one undo entry.
- With lock `position`, adjust mode still works. With `all` it does not.
- "Add empty frame" in the Photos panel: a frame with "Add a photo" text that takes the next photo dropped on it.

## Done when

- [x] In `cover` no gap appears for any zoom, pan or frame size (property test with random values)
- [x] Dragging right moves the photo right on screen for items rotated by 90° and 180° and for flipped items
- [x] Changing circle to heart and back keeps zoom and pan
- [x] Leaving with Escape leaves no undo entry

## Notes

- Also new: `AdjustBar.svelte`, `render/adjustView.ts`, `sliding.ts`. Touched: `store`, `commands`, `shortcuts`, `autosave`,
  `StageController`, `drawItem`, `select`, `gestures`, `FloatingBar`, `ItemMenu`, `PhotosPanel`, `Slider`, `lib/doc`.
- Fill and Fit keep zoom and pan. Match photo ratio shrinks the frame, and resets both. A slider is no longer a "field".
- With lock `position`, Square and Circle are off for a frame that is not square, and so is Match photo ratio.
- Tried by hand in Chromium only, with emulated touch. Safari and its trackpad pinch are not tried.
