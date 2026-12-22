# 032 · Dashboard

**Needs:** 011, 030, 031 · **Read:** `api.md § Designs`; `ui.md § Principles` and `§ Wording`
**Files:** `frontend/src/routes/(app)/`, `frontend/src/lib/dashboard/`

## Goal

After signing in, users see their designs and can open, rename, duplicate or delete them.

## Build

- Grid of cards: thumbnail on a checkerboard (a drawing of the design's shape until story 071), name, size, "changed
  2 hours ago". More load while scrolling, with a "Load more" button as fallback.
- Card menu: Open, Rename (in place), Duplicate, Delete (asks first, because it cannot be undone).
- Main buttons: "New design" (until story 033 it creates a 1080 × 1080 square) and "PNG creator".
- Empty state: one sentence and the two buttons.
- Loading placeholders, and an error state with "Try again".

## Done when

- [ ] All actions work in the browser and survive a reload
- [ ] Rename: Enter saves, Escape cancels, an empty name is refused
- [ ] Works at 360 px width and with the keyboard alone
