# 085 · Remove a background in the editor

**Needs:** 051, 082, 086 · **Read:** `document-model.md § Types`; `api.md § Assets`
**Files:** `frontend/src/lib/editor/cutout.ts`, `FloatingBar.svelte`, `frontend/src/routes/(app)/png/`

## Goal

Users remove a photo's background without leaving their design.

## Build

- "Remove background" for a selected photo: `getMask` from story 082, applied to the full-size photo, uploaded as `cutout`
  named "{photo name} cutout" with `sourceAssetId`, then swap `assetId`. It also shows up in My PNGs.
- Place, frame, zoom and pan stay, because the cutout keeps the size of the original. Do not trim here.
- While it works the photo stays usable, with a progress ring. If the photo was deleted or replaced meanwhile, drop the
  result. A second try on the same photo reuses the first result.
- "Restore background" when the photo has a `sourceAssetId` that still exists.
- "Edit cutout" opens the PNG creator with this photo and mask. "Apply" there returns to the design and swaps the photo.

## Done when

- [ ] Remove, undo and redo work and are one undo entry
- [ ] A cutout over a circle photo shows the photo behind it, on screen and in the export
- [ ] Edit cutout and apply keeps the item in the same place
- [ ] Works for photos with lock `position` and is disabled for `all`
