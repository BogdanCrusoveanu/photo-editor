# 052 · Layers panel

**Needs:** 043 · **Read:** `document-model.md § Lock rules`; `ui.md § Components`
**Files:** `frontend/src/lib/editor/panels/LayersPanel.svelte`, `frontend/src/lib/ui/SortableList.svelte`

## Goal

Users see all items in stacking order and can reorder, rename, hide, lock and select them.

## Build

- Front item at the top of the list, so reverse `items`. Row: grip, thumbnail, name, eye, lock.
- Click selects, Shift+click a range, Mod+click adds. The selection matches the canvas in both directions and the row
  scrolls into view.
- Reorder by dragging, with a line that shows the target. Several selected rows move together and keep their order. With
  the keyboard: focus the grip, Space to lift, arrows to move, Space to drop, Escape to cancel, announced to screen readers.
- Double-click or F2 renames.
- Bottom row "Background": opens the design's properties and cannot be moved.
- Mouse over a row outlines the item on the canvas.

## Done when

- [ ] Reordering changes what covers what on the canvas, in one undo entry
- [ ] Items with lock `all` can be selected here and unlocked
- [ ] Works with the keyboard alone and stays quick with 300 items
