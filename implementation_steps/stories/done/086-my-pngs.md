# 086 · My PNGs: save, name, search, reuse

**Needs:** 021, 050, 080 · **Read:** `api.md § Assets`; `ui.md § Principles` and `§ Wording`
**Files:** `frontend/src/routes/(app)/pngs/`, `frontend/src/lib/library/`, `frontend/src/lib/editor/panels/PhotosPanel.svelte`

## Goal

Users save a finished PNG under a name, find it later in "My PNGs", and download it or use it in a design.

## Build

**Saving in the PNG creator**
- "Save" next to "Download PNG", also Mod+S. It uses the name field from story 080. An empty name puts the focus there.
- Sends the result of `compose` as `kind: cutout`, with the name. Afterwards: "Saved to My PNGs" with a link to it.
- Saved PNGs never change, because designs may use them. Saving again after an edit makes a second one and suggests the
  next free name ("Logo 2").
- Leaving the page with unsaved work asks: Save, Leave without saving, Stay.

**My PNGs page** (`/pngs`, in the top bar between PNG creator and the account menu)
- Grid on a checkerboard with name, size in pixels and date. More load while scrolling.
- Search field with the focus on opening. It searches 200 ms after the last key, keeps the text in the address (`?q=`), and
  ignores answers that arrive too late. No match: "No PNG named “x”" with **Clear search**.
- Per PNG: **Use in a design** (a new one, or one of the latest five), **Download**, **Rename** (in place), **Edit** (opens
  it in the PNG creator), **Delete** (asks first; if designs use it, says how many and keeps it).
- Empty: one sentence and "Create a PNG".

**In the editor**
- The Photos panel gets the same search field and a filter: All, Photos, My PNGs. Click or drag adds the PNG on top.
- Build the list, search and rename once in `lib/library/` and use it in both places.

## Done when

- [x] Paste, name it "Logo roșu", save, reload, search "logo rosu", find it, download it: the file is `Logo roșu.png`
- [x] The same PNG can be added to two designs from the editor panel
- [x] Renaming shows everywhere without a reload and changes no design
- [x] Fast typing never shows results of an older search (test with delayed answers)
- [x] Works at 360 px width and with the keyboard alone

## Notes

- Also touched: `lib/cutout/` (`saving.svelte.ts`), `EditorShell`, `addPhotos`, `NewDesignForm`, and the server's "in use" message, which said "This photo".
- A PNG from My PNGs always goes on top, or into the empty frame it is dropped on. It fills neither an empty design nor collage cells, which would cut it off.
- A PNG over 25 MB is scaled down to fit, as in 085. Over 50 megapixels the server refuses it, and the message says to choose a smaller size.
- **Edit** opens a cutout made in the editor with its original, so parts can be brought back. What is saved from the PNG creator has no `sourceAssetId`, because its crop and size can differ from the photo's.
- Lists in other tabs hear of saves, renames and deletions through a `BroadcastChannel` (`lib/library/changes.ts`).
