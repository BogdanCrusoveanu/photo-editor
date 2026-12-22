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

- [ ] Tests: Windows and macOS, a layout where the bracket keys produce letters, capital letters with Caps Lock on, no
      shortcut while typing in a field
- [ ] Tests: no combination is used twice, and every entry has an existing command
- [ ] Ten quick arrow presses are one undo step
