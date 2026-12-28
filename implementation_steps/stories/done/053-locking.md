# 053 · Lock items in place

**Needs:** 052 · **Read:** `document-model.md § Lock rules`
**Files:** `frontend/src/lib/editor/commands.ts`, `FloatingBar.svelte`, `LayersPanel.svelte`

## Goal

Users can fix a photo or PNG in place, so work on other items never moves it by accident.

## Build

- The lock button (floating bar, layers panel, Mod+Shift+L) switches between `none` and `position`.
- Its menu has three choices with one line each: **Unlocked**; **Lock position** "Stays in place. You can still change the
  photo."; **Lock everything** "Cannot be selected on the canvas."
- A mixed selection locks everything first; the next press unlocks everything.
- Trying to drag a locked item shakes its lock icon once. No message.
- "Unlock all" in the right-click menu of the empty canvas, if anything is locked.
- Delete on a selection with only locked items shows "Locked. Unlock it to delete." with an **Unlock** button.

## Done when

- [x] A locked photo does not move by drag, arrow keys, align, number fields, pinch or group moves (one test per way)
- [x] In a mixed selection only the unlocked items move
- [x] Locking is an undo entry and is saved with the design

## Notes

- Align (056), number fields (054) and groups (062) do not exist yet. `locking.test.ts` tests the edits that they will make,
  because the lock is checked in `ops.ts`. Their stories must use these edits.
- The menu opens with the arrow beside the lock in the floating bar, and with a right-click or Shift+F10 on the lock of a
  layer. An arrow in each row would leave too little room for the names. Safari on iOS has no right-click, so there only the
  bar has it.
- With several locked items the message says "Unlock them". With reduced motion the lock does not shake.
- Also touched: `ops`, `shortcuts`, `select`, `marks`, `StageController`, `Canvas`, `ItemMenu`, `EditorShell`, `MenuItems`, `Menu`.
