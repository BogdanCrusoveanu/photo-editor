# 062 · Group items

**Needs:** 052, 057 · **Read:** `document-model.md § Groups` · **Files:** `frontend/src/lib/doc/groups.ts`, `LayersPanel.svelte`

## Goal

Several items can be kept together and handled as one.

## Build

- `group(doc, ids)`: gives all the same new `groupId` and moves them together in `items`, to the place of the front one.
  Items already in groups leave the old one. `ungroup(doc, groupId)` clears it.
- Clicking a member selects the group; double-click selects one member; Escape goes back to the group.
- The layers panel shows a group as a row that opens. Moving the row moves all members.
- Lock and visibility buttons on the group row apply to all members.
- Duplicating or pasting a group creates a new group.

## Done when

- [x] Tests: members stay next to each other after every reorder; a group with one member left is dissolved
- [x] Moving, scaling and rotating a group keeps the arrangement, in one undo entry
- [x] A locked member of a moving group stays in place

## Notes

- Also changed: reorder, align and collage edits, so that they keep groups whole, and `SortableList` (`partsOf`).
- Hidden members move with their group. The X, Y, W, H fields still set each selected item, as for any selection.
