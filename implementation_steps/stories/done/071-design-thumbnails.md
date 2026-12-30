# 071 · Design thumbnails

**Needs:** 044, 070 · **Read:** `api.md § Designs` (thumbnail)
**Files:** `frontend/src/lib/editor/thumbnail.ts`, `frontend/src/lib/dashboard/`

## Goal

The dashboard shows what each design looks like.

## Build

- After a successful save, when the browser is idle and at most every 30 s, render with `renderDoc` at 512 px longest side
  and upload it. Also once when leaving the editor.
- A failed thumbnail is never shown to the user and never blocks saving or leaving.
- The dashboard loads `thumbnail?v={revision}`, lazily, with a drawing of the shape until it arrives.

## Done when

- [x] Editing and returning to the dashboard shows the new picture
- [x] Transparent designs show the checkerboard
- [x] With the thumbnail endpoint failing, saving still works

## Notes

- `Autosave` and `EditorShell` changed too: they tell `Thumbnails` of each save and of leaving.
- Leaving uploads only if the picture lags behind, so an unchanged tab cannot replace a newer one.
- The upload ends after the dashboard has loaded, so `dashboard/pictures.ts` makes the card ask again.
- A browser test covers the dashboard with a stand-in API; `thumbnail.test.ts` covers the 30 s gap.
