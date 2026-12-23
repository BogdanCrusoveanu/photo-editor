# 045 · Keyboard shortcuts

**Needs:** 043 · **Read:** `shortcuts.md § Keyboard`; `editor-engine.md § Adding a feature`
**Files:** `frontend/src/lib/editor/shortcuts.ts`, `ShortcutsDialog.svelte`

## Goal

Frequent actions have shortcuts, and users can find them inside the app.

## Build

- One table in `shortcuts.ts` maps key combinations to command ids. Tooltips, menus and the help dialog read from it, so
  nothing is written twice.
- `matchShortcut(event, platform)` is a pure function with the rules from the reference.
- One `keydown` listener for the editor. Hold Space for the hand tool; release also when the window loses focus.
- Arrow nudges use `coalesce: 'nudge'`.
- Help dialog on `?` and in the top bar menu: grouped, searchable, with Cmd symbols on macOS.
- Shortcuts for features that do not exist yet stay out of the table. Their stories add them.

## Done when

- [x] Tests: Windows and macOS, a layout where the bracket keys produce letters, capital letters with Caps Lock on, no
      shortcut while typing in a field
- [x] Tests: no combination is used twice, and every entry has an existing command
- [x] Ten quick arrow presses are one undo step

## Notes

- Also touched: `commands.ts` (new commands, `Shell`), `EditorShell`, `TopBar`, `FloatingBar`, `Dialog.svelte` (first focus).
- The hand tool did nothing yet, so dragging with it is new in `StageController`, with a button in the top bar.
- Tab and Shift+Tab stay out of the table: story 091 makes the canvas focusable and adds them.
- Tried by hand in Chromium only. macOS was checked there with a changed `navigator.platform`.
