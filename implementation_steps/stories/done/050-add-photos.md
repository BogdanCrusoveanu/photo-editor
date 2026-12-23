# 050 · Add photos to a design

**Needs:** 021, 022, 043 · **Read:** `document-model.md § Types` and `§ Placing a photo in its frame`; `api.md § Assets`
**Files:** `frontend/src/lib/editor/panels/PhotosPanel.svelte`, `frontend/src/lib/editor/addPhotos.ts`

## Goal

Photos get onto the design by paste, drop, file picker or from the library, stacked on top of each other.

## Build

- Photos panel: "Add photos" button, thumbnails of all uploads (loads more while scrolling), drag onto the canvas or click
  to add. Menu: Delete photo; for `ASSET_IN_USE` say how many designs use it.
- Where a new photo goes:
  1. Dropped on an empty frame: fills that frame.
  2. The design is empty: the photo fills the whole design (`cover`, frame = design size). On a circle design it is then
     visibly fitted into the circle.
  3. Otherwise: centred on the drop point or view, at most 60% of the design, own ratio, on top of the others.
- Several at once: placed with a 24 px offset, all selected, one undo entry.
- Show the photo at once from the local file with a progress ring. Add it to the document only when the upload has
  finished, so autosave never saves an id that does not exist.
- "Replace photo" keeps frame, shape and lock, and resets zoom and pan.
- Command "Fill the design with the photo" (F): frame = design size, `cover`, rotation 0.

## Done when

- [x] Paste into an empty circle design fills the circle; a second paste lands on top, smaller
- [x] A transparent PNG shows what is behind it
- [x] Five dropped files, one of them broken: four appear, one message explains the fifth
- [x] One undo removes all photos added together; redo brings them back without a new upload

## Notes

- `addPhotos.ts` became `addPhotos.svelte.ts`. New: `lib/doc/photos.ts`, `lib/library/photos.svelte.ts`, `UploadRings`.
- Also touched: `commands`, `shortcuts` (P, F), `history`, `store`, `StageController`, `imageCache`, `Canvas`, `EditorShell`,
  `FloatingBar`, `ItemMenu`, and in `lib/intake` the queue, `dropTarget`, `pickFiles` and pasting into a field.
- Photos added together go into the design when the last upload has ended. The ring also cancels its photo.
- Tried by hand in Chromium only, with made-up paste and file-drop events; the drag from the panel was a real one.
