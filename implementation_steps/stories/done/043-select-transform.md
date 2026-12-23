# 043 · Select, move, resize, rotate

**Needs:** 042 · **Read:** `editor-engine.md § Rendering items` and `§ Undo`; `shortcuts.md § Mouse and trackpad`;
`document-model.md § Lock rules`
**Files:** `frontend/src/lib/editor/tools/select.ts`, `frontend/src/lib/editor/render/transformer.ts`, `FloatingBar.svelte`

## Goal

Items can be selected and changed directly on the canvas, the way people know from other design tools.

## Build

- Selection by click, Shift+click and rectangle. The rectangle selects what it touches, including rotated items. Items
  hidden behind others are reachable by Alt+click, which goes one deeper each time.
- `Konva.Transformer` for one or many items: corners keep the ratio, sides do not, minimum size 4 px, no flipping when
  dragged past the edge (`flipEnabled: false`), rotation handle with 15° steps on Shift. Handles stay the same size on
  screen at every zoom.
- Side handles on photos change the frame; the photo keeps filling it.
- One drag, resize or rotation is one undo entry, for one item or many. Escape during a drag puts everything back.
- Lock `position`: selectable, no handles, lock icon in the outline. Lock `all`: clicks go through to what is behind.
- `store.live` holds current x, y, w, h and rotation while dragging. Show size or angle next to the pointer.
- Floating bar above the selection; it moves below when there is no room, and hides while dragging. First buttons:
  Duplicate, Delete.
- Alt+drag leaves the original and moves a copy.

## Done when

- [x] Rotating to 30° and resizing from a corner keeps the opposite corner fixed within 0.5 px
- [x] Three selected items resize together, and one undo restores all three
- [x] Locked items behave as in the lock table
- [x] Values in the document are finite and rounded to 0.01
- [x] A drag with 200 items on the canvas stays smooth (over 50 frames per second on a normal laptop)

## Notes

- Click, rectangle and move are worked out by the tool itself; `Konva.Transformer` only resizes and rotates.
- Several items with any of them turned get corner handles only: a side or free resize would skew them.
- An item wholly outside the design shape cannot be selected on the canvas, only with undo or the layers panel.
- `render/testStage.ts` gives tests a Konva stage without a browser, for this tool and the next ones.
