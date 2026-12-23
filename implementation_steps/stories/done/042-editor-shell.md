# 042 · Editor screen

**Needs:** 033, 041 · **Read:** `ui.md § Editor layout` and `§ Tokens`; `api.md § Designs`
**Files:** `frontend/src/routes/design/[id]/`, `frontend/src/lib/editor/{EditorShell,TopBar,ToolStrip}.svelte`

## Goal

Opening a design shows the full editor frame with the design in the middle.

## Build

- Delete the placeholder page `frontend/src/routes/(app)/design/[id]/`.
- Load the design, run `parseDoc`, create the `EditorStore`, put it in context.
- Top bar: back, name (click to rename), place for the save state, undo and redo with the action in the tooltip ("Undo
  move"), zoom menu, Export button (disabled until story 070).
- Left strip and panel, right panel, and the area for the floating bar. Panels are placeholders that later stories fill.
  Remember open panels in `localStorage`.
- States: loading, not found, document from a newer version ("This design was made with a newer version. Reload the
  page."), no connection with "Try again".
- Prevent the browser's own page zoom and back-swipe over the canvas only.

## Done when

- [x] Creating a circle design opens the editor with the circle centred
- [x] Undo and redo buttons follow the store
- [x] At 800 px width the strip moves to the bottom and panels open as sheets
- [x] Unknown design ids show the not-found state with a way back

## Notes

- Also touched: `Canvas.svelte` (page zoom), `NewerDocError` in `schema.ts`, the two links to the editor, `open.ts`, `panels.svelte.ts`.
- The editor is at `routes/design/[id]/`, outside `(app)`, so it brings its own sign-in check and dialog.
- Only the left panel is remembered: the right one is always shown on a wide screen, and sheets start closed.
