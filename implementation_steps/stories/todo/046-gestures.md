# 046 · Touch and trackpad gestures

**Needs:** 043 · **Read:** `shortcuts.md § Mouse and trackpad` and `§ Touch`
**Files:** `frontend/src/lib/editor/tools/gestures.ts`

## Goal

The editor feels natural on a trackpad, tablet and phone.

## Build

- `gestures.ts` turns pointer events into `pan`, `pinch`, `tap`, `doubleTap`, `longPress`, `multiTap`. Keep the recognition
  a pure state machine: events and time in, gestures out.
- `touch-action: none` on the canvas element only.
- Two fingers on the selected item scale and rotate it around the middle of the fingers, with a light snap at 0°, 45° and
  90°. Elsewhere they zoom and pan the view. The start decides; it does not switch midway.
- A second finger during a one-finger drag cancels the drag and starts the pinch.
- Trackpad: `wheel` with `ctrlKey` is a pinch, without it a pan. Safari sends `gesturestart` and `gesturechange`; support
  them. Respect `deltaMode`.
- One gesture is one undo entry. Zoom and pan are never undo entries.

## Done when

- [ ] Tests feed recorded event lists for every row of the touch table
- [ ] By hand on a touch device or in browser emulation: pinch a photo, pinch the view, press for the menu, two-finger tap
- [ ] The page itself never zooms or scrolls while touching the canvas, and still does elsewhere
