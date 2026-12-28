# 056 · Snapping, alignment, distribution

**Needs:** 043 · **Read:** `editor-engine.md § Rendering items`; `document-model.md § Lock rules`
**Files:** `frontend/src/lib/doc/{snap,align}.ts`, `frontend/src/lib/editor/render/guides.ts`

## Goal

Items line up with each other and with the design without careful aiming.

## Build

- `snap.ts` (pure): input is the moving box, the other boxes and the design; output is the correction and the guide lines.
  Snap edges and centres to other items' edges and centres and to the design's edges and centre. Then equal gaps between
  neighbours. Rotated items use their bounding box.
- Snap within 6 px on screen, so divide by the zoom. When several match, the nearest wins; the design's centre wins a tie.
- Works while moving and while resizing (only the dragged edge snaps). Mod turns it off while held; a setting turns it off
  for good.
- Collect target lines once at the start of a drag, only from visible items in view.
- Align left, centre, right, top, middle, bottom: one item aligns to the design, several to their common box. Distribute
  horizontally and vertically for three or more. Locked items do not move but count as reference.

## Done when

- [x] Tests for edges, centres, equal gaps, ties, zoom 25% and 400%, and rotated items
- [x] Guides appear only while snapped and vanish on release
- [x] A snap calculation with 300 items takes under 2 ms (test with a generous limit)
- [x] Align and distribute are one undo entry each

## Notes

- A resize snaps to edges and centres, not to equal gaps. A box turned by other than a quarter turn does not snap on resize.
- A two-finger pinch does not snap. The setting is "Snap to guides", in the design's properties.
- Distribute keeps the first, the last and locked items in place. Align and distribute leave hidden items out.
