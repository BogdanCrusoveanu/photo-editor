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
| While typing: finish / bold / italic | Escape / Mod+B / Mod+I |
| Add photo | P |
| Hold for hand tool | Space |
| Zoom in / out / 100% / fit | Mod+= / Mod+- / Mod+0 / Shift+1 |
| Save now | Mod+S |
| Export | Mod+E |
| Show all shortcuts | ? |

PNG creator: B erase brush, R restore brush, W wand, C crop, `[` and `]` brush size, X hold to see the original,
Enter use the suggestion, Escape ignore it, Mod+S save to My PNGs. While Alt is held, the brush and the wand do the other of
erase and restore. With the wand, a click or a tap picks a colour, and dragging moves the picture. With the brush, one finger, a pen or the main button paints; two fingers, the wheel or the middle button move the picture. A second
finger takes back what the first one painted, and fingers do nothing while a pen or the mouse paints.

Rules:

- Ignore shortcuts while the user types in a field (a slider is none) or a dialog is open. Escape still works there: in a
  dialog or menu it only closes that, and in a field it also selects nothing, unless the field used it
  (`defaultPrevented`).
- Match letters by `event.key`, so every layout works. Match brackets and digits by `event.code`, because many layouts
  put letters on those keys. If `event.key` is not a Latin letter (Greek, Cyrillic), match letters by `event.code` too.
- `=`, `-` and `?` count as typed, with Shift or without, and before the place of the key: German has `+` where others
  have `]`, and it zooms in. `+` is the same as `=`.
- Ignore everything with Alt: Ctrl+Alt is AltGr, which types characters.
- Call `preventDefault` only when a command ran. Keys that are held down repeat moves, order, zoom and undo; the other
  commands run once, and the browser still does not get the key.
- Space and Enter press a button that was reached with Tab. On one that was clicked with the mouse, they are shortcuts.
- While a photo is adjusted, Enter finishes, Escape cancels, and the arrows move the photo in its frame.
- Escape in the middle of a drag, also of a slider, only takes back that drag. The one exception is dragging a photo in
  its frame, where it cancels all of the adjusting.
- Do not use Mod+N, Mod+T, Mod+W or Mod+L: browsers keep them.

## Layers panel

Tab goes to one row: its grip, name, eye and lock. These keys work on a row that was reached with the keyboard, and F2 also
on one that was clicked. After a click the others stay shortcuts, so that the arrows move the item.

| Action | Keys, or mouse |
|---|---|
| Other row / first or last row | Up, Down / Home, End |
| Along the row | Left, Right |
| Select this one only | Space or Enter on the name / click |
| Select a range | Shift+Space, Shift+Up, Shift+Down / Shift+click |
| Add to the selection, or take out | Mod+Space, Mod+Enter / Mod+click |
| Reorder | Space on the grip lifts, Up, Down, Home and End move, Space drops, Escape cancels / drag the row |
| Rename | F2 / double-click |
| Open or close a group | its arrow / double-click on the row |
| Choose how it is locked | Shift+F10 or the menu key on the lock / right-click on the lock |

While a row is lifted, shortcuts without Mod do nothing. One with Mod works, and ends the move if it changes the list.

A finger drags a row by its grip only, and scrolls the list elsewhere.

## Mouse and trackpad

| Gesture | Result |
|---|---|
| Click / Shift+click | Select / add or remove from the selection |
| Drag on an empty area | Select with a rectangle |
| Drag an item | Move. Shift keeps one axis, Alt drags a copy, Mod turns snapping off |
| Drag a photo of a collage cell to another cell | Swap the two photos. Also with a finger |
| Drag a corner | Resize with ratio. Shift frees the ratio, Alt resizes from the centre |
| Drag a side | Resize one side |
| Drag the round handle | Rotate. Shift snaps to 15° |
| Click or tap a group | Select all of it |
| Double-click a member of a group | Select it alone; Escape goes back to the group |
| Double-click a photo | Adjust it inside its frame |
| Double-click or double tap a text | Type in it. A press elsewhere finishes |
| Click or tap with the text tool | Add a text there and type in it |
| Right-click | Menu for the item. Where nothing can be selected: Unlock all, if anything is locked |
| Two-finger scroll or wheel | Pan. Shift+wheel pans sideways |
| Pinch or Mod+wheel | Zoom at the pointer |
| Middle button, or Space, and drag | Pan |

While a photo is adjusted, dragging moves it in its frame, wheel and pinch zoom it at the pointer, and a click beside the
frame finishes. Touch does the same with one finger, two fingers and a tap.

## Touch

| Gesture | Result |
|---|---|
| Tap / drag an item | Select / move |
| Two fingers on the selected item | Scale and rotate it |
| Two fingers elsewhere | Zoom and pan |
| Double tap a photo | Adjust it inside its frame |
| Press for 500 ms | The same menus as a right-click |
| Two-finger tap / three-finger tap | Undo / redo |

- Two fingers are on the selected item when the middle between them is inside its box, or inside the box around several.
  How they start decides, and it stays that way until one of them leaves. A locked item is "elsewhere".
- The angle is pulled to 0°, 45°, 90° and so on, and to the angle that the item had, from less than 4° away.
- A second finger puts back what one finger was dragging, and starts a pinch. It never undoes anything then.
- With the hand tool, one finger moves the view, and two do so everywhere.
- While a mouse or a pen drags something or moves the view, fingers do nothing, so a palm can rest on the screen.
