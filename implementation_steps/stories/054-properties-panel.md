# 054 · Exact dimensions and properties

**Needs:** 043 · **Read:** `document-model.md § Types`; `ui.md § Components`; `editor-engine.md § Undo`
**Files:** `frontend/src/lib/editor/panels/PropertiesPanel.svelte` and section components next to it

## Goal

Every selected item can be set to an exact size, position and look.

## Build

- Sections register themselves with `appliesTo(items)`. The panel shows those that fit the whole selection.
- **Size and position**: X, Y, W, H, rotation, ratio lock, unit (px, cm, mm, inch; one setting for the whole editor). X and Y
  are the top-left corner of the unrotated box, because people expect that. The document stores the centre, so convert.
- **Look**: opacity, flip horizontally, flip vertically.
- Several items: equal values show normally, different ones show "Mixed". Entering W applies it to each item. X and Y move
  the selection as a whole.
- Fields use `preview` and `commit`, so one slider move is one undo entry. While dragging on the canvas they show
  `store.live`.
- Locked items: fields that may not change are disabled, with the reason in the tooltip.
- Nothing selected: show the design section (story 055).

## Done when

- [ ] W 500 with the ratio locked changes H correctly and keeps the top-left corner in place at rotation 0
- [ ] `5 cm` at 300 DPI becomes 590.55 px, and switching units never changes the document
- [ ] Mixed values, limits (at least 4 px) and typed sums work
- [ ] One slider drag is one undo entry
