# 044 · Autosave

**Needs:** 042 · **Read:** `api.md § Designs` (PUT) · **Files:** `frontend/src/lib/editor/autosave.svelte.ts`, `TopBar.svelte`

## Goal

Work is saved without thinking about it, and nobody loses edits because of a second tab or a bad connection.

## Build

- A change of `store.doc` starts a 1.5 s timer. Save at the latest 10 s after the first unsaved change. Never two saves at
  once: changes made during a save trigger the next one.
- No save between `begin` and `end`.
- State in the top bar: "Saved", "Saving…", "Offline, will retry", "Not saved" with a button. Announce only problems to
  screen readers.
- No connection or 5xx: retry after 2, 4, 8 up to 60 s, and at once when the browser comes back online.
- 409: stop saving and show a dialog, "This design was changed in another tab": **Load the other version**, or
  **Keep mine as a copy** (creates a new design). Never overwrite.
- 401: the sign-in dialog from story 011, then continue.
- Leaving inside the app waits for the save. Closing the tab with unsaved work shows the browser's warning.
- Mod+S saves at once.

## Done when

- [x] Tests with fake timers and a fake API: burst of edits gives one save; edit during a save gives a second; retry after
      failure; 409 stops all saving
- [x] By hand: two tabs on one design show the dialog, and both choices keep the work
- [x] By hand: stop the server, edit, start it again, and the design is saved

## Notes

- Also touched: `EditorShell`, `SaveState` and `ConflictDialog.svelte`, `store.isChanging`, `open.ts`, `createDesign`.
- "Load the other version" is an undo step, so Undo brings the user's own version back and saves it.
- A design deleted elsewhere (404) shows the same dialog, with only "Keep mine as a copy".
- If saving fails while leaving inside the app, a dialog offers to leave without saving.
- Mod+S is handled in `EditorShell` until story 045 moves it into its table.
