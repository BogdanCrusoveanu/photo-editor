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

- [ ] A locked photo does not move by drag, arrow keys, align, number fields, pinch or group moves (one test per way)
- [ ] In a mixed selection only the unlocked items move
- [ ] Locking is an undo entry and is saved with the design
