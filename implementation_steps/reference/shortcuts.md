# Shortcuts and gestures

`Mod` is Ctrl on Windows and Linux, Cmd on macOS.

## Keyboard

| Action | Keys |
|---|---|
| Undo / redo | Mod+Z / Mod+Shift+Z or Mod+Y |
| Copy, cut, paste | Mod+C, Mod+X, Mod+V |
| Duplicate | Mod+D |
| Delete | Delete or Backspace |
| Select all / select nothing | Mod+A / Escape |
| Next / previous item | Tab / Shift+Tab (canvas focused) |
| Nudge 1 px / 10 px | Arrows / Shift+Arrows |
| Forward / backward | Mod+] / Mod+[ |
| To front / to back | Mod+Shift+] / Mod+Shift+[ |
| Lock or unlock | Mod+Shift+L |
| Hide or show | Mod+Shift+H |
| Group / ungroup | Mod+G / Mod+Shift+G |
| Adjust photo in its frame, or edit text | Enter |
| Fill the design with the photo | F |
| Bold / italic (text selected) | Mod+B / Mod+I |
| Tools: select, hand, shape, text | V, H, S, T |
| Add photo | P |
| Hold for hand tool | Space |
| Zoom in / out / 100% / fit | Mod+= / Mod+- / Mod+0 / Shift+1 |
| Save now | Mod+S |
| Export | Mod+E |
| Show all shortcuts | ? |

PNG creator: B erase brush, R restore brush, W wand, C crop, `[` and `]` brush size, X hold to see the original,
Enter use the suggestion, Escape ignore it, Mod+S save to My PNGs.

Rules:

- Ignore shortcuts while the user types in a field or a dialog is open. Escape still works there.
- Match letters by `event.key`, so every layout works. Match brackets and digits by `event.code`, because many layouts
  put letters on those keys.
- Call `preventDefault` only when a command ran.
- Do not use Mod+N, Mod+T, Mod+W or Mod+L: browsers keep them.

## Mouse and trackpad

| Gesture | Result |
|---|---|
| Click / Shift+click | Select / add or remove from the selection |
| Drag on an empty area | Select with a rectangle |
| Drag an item | Move. Shift keeps one axis, Alt drags a copy, Mod turns snapping off |
| Drag a corner | Resize with ratio. Shift frees the ratio, Alt resizes from the centre |
| Drag a side | Resize one side |
| Drag the round handle | Rotate. Shift snaps to 15° |
| Double-click a photo | Adjust it inside its frame |
| Right-click | Menu for the item |
| Two-finger scroll or wheel | Pan. Shift+wheel pans sideways |
| Pinch or Mod+wheel | Zoom at the pointer |
| Middle button, or Space, and drag | Pan |

## Touch

| Gesture | Result |
|---|---|
| Tap / drag an item | Select / move |
| Two fingers on the selected item | Scale and rotate it |
| Two fingers elsewhere | Zoom and pan |
| Double tap a photo | Adjust it inside its frame |
| Press for 500 ms | Item menu |
| Two-finger tap / three-finger tap | Undo / redo |
