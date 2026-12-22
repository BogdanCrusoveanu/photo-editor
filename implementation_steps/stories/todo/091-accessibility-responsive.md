# 091 · Accessibility and small screens

**Needs:** 090 · **Read:** `ui.md`, `shortcuts.md` · **Files:** across `frontend/src`

## Goal

Everyone can use the app, on a phone too.

## Build

- axe checks in Playwright for sign in, dashboard, editor, export, PNG creator, in both themes.
- The canvas is a focusable region with a name. Tab moves through the items, and a polite live region says "Photo beach.jpg,
  2 of 5, locked". Moves and undo are announced shortly.
- Focus stays inside dialogs and returns to the button that opened them.
- 360 px width: every journey from story 090 can be done. Sheets do not cover the selected item. The on-screen keyboard does
  not hide the field in use.
- 200% browser zoom, forced colours, reduced motion.
- Fix what you find here if it is small; otherwise file a bug.

## Done when

- [ ] No serious or critical axe findings
- [ ] Journey 1 works with the keyboard and a screen reader (NVDA), and on a phone; write down device and date
- [ ] No sideways scrolling at 360 px outside the canvas
