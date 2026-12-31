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

- [x] Remove, undo and redo work and are one undo entry
- [x] A cutout over a circle photo shows the photo behind it, on screen and in the export
- [x] Edit cutout and apply keeps the item in the same place
- [x] Works for photos with lock `position` and is disabled for `all`

## Notes

- Built before 086. Cutouts are saved as `kind: cutout`, so My PNGs only has to list them. `lib/library/cutouts.ts` saves one, for 086 too.
- "Edit cutout" goes through `/png?design=…&item=…` and offers only the brush, the wand and the edge settings: crop, shape, size and trim would move the photo. As with any way out of the editor, older undo steps are gone afterwards.
- A PNG over the 25 MB limit is scaled down in the same proportions. The PNG creator works on at most 4096 px, so an edited cutout is no larger.
- `cutout.ts` became `cutout.svelte.ts`. The bar shows Remove or Restore, or Edit cutout if neither is possible. The menu of the photo and its properties always have Edit cutout.
- With the real model, a 5600 × 4200 photo took 10 s and held the page up for at most 0.4 s.
