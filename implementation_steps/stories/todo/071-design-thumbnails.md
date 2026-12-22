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

- [ ] Editing and returning to the dashboard shows the new picture
- [ ] Transparent designs show the checkerboard
- [ ] With the thumbnail endpoint failing, saving still works
