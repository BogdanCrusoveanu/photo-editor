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

- [ ] Paste, name it "Logo roșu", save, reload, search "logo rosu", find it, download it: the file is `Logo roșu.png`
- [ ] The same PNG can be added to two designs from the editor panel
- [ ] Renaming shows everywhere without a reload and changes no design
- [ ] Fast typing never shows results of an older search (test with delayed answers)
- [ ] Works at 360 px width and with the keyboard alone
