# Interface

## Principles

- A new user can paste a photo and download a result without reading help.
- Every shortcut and gesture also has a visible button.
- Show only controls that apply to the current selection.
- Never ask "are you sure?" for something undo can bring back. Do ask before deleting a design, photo or account.
- Keep the interface neutral, so colour comes from the user's photos.

## Editor layout

```
┌────────────────────────────────────────────────────────────────────────┐
│ ‹ Designs   Name · Saved      ↶ ↷   ✋ − 100% +  Fit   ⋯   [ Export ] │  top bar, 52 px
├────┬───────────────┬─────────────────────────────────────┬─────────────┤
│ Ph │ panel of the  │                                     │ Properties  │
│ La │ chosen tool:  │              canvas                 │ of the      │
│ Co │ photos,       │      (grey area, design centred)    │ selection,  │
│ Sh │ layouts,      │                                     │ or of the   │
│ Tx │ layers ...    │     [ floating selection bar ]      │ design      │
└────┴───────────────┴─────────────────────────────────────┴─────────────┘
  56 px    260 px                                              280 px
```

- Left strip, icon with label: Photos, Layers, Collage, Shapes, Text.
- ✋ is the hand tool. ⋯ has Select all, Save now and Keyboard shortcuts. Under 900 px the hand tool moves into the zoom
  menu, and under 640 px ⋯ is hidden.
- The floating bar sits above the selection with the most used actions: Adjust photo, Fill the design, Remove
  background, Lock, Duplicate, Delete. While a photo is adjusted, a bar at the bottom of the canvas takes its place: Zoom,
  Reset position, Cancel, Done.
- Under 900 px wide: strip at the bottom, panels open as sheets from the bottom, one at a time. The strip then also has
  Properties, in place of the right panel.

## Tokens

CSS variables in `lib/ui/tokens.css`, exposed to Tailwind with `@theme inline`. Follow the system theme, with a manual switch.
All text pairs below pass WCAG AA (4.5:1). `border-strong` passes 3:1 for control outlines.

| Token | Light | Dark |
|---|---|---|
| `bg` (area behind the design) | `#ECEEF1` | `#16181B` |
| `panel` | `#FFFFFF` | `#1F2226` |
| `text` | `#1C1F23` | `#ECEEF0` |
| `muted` | `#5B626B` | `#A3ABB5` |
| `border` | `#D9DDE2` | `#33383E` |
| `border-strong` | `#868E98` | `#6F7883` |
| `accent` / `on-accent` | `#0B63CE` / `#FFFFFF` | `#6CB0FF` / `#0B1A2B` |
| `danger` | `#C0291F` | `#FF8A80` |
| `guide` (snap lines) | `#E5007D` | `#FF5CB0` |

- Font: the system UI stack. Sizes 12, 13, 14, 16, 20, 28. Use tabular numbers in number fields.
- Spacing in steps of 4 px. Corner radius 6 px for controls, 10 px for panels and dialogs.
- Controls are 32 px high, and 44 px when the pointer is coarse (touch).
- Transparent areas show an 8 px checkerboard.
- Animations up to 150 ms, off when the user prefers reduced motion.

## Components

In `lib/ui/`: `Button`, `IconButton` (needs a label, shows a tooltip with the shortcut), `NumberField`, `Slider`, `ColorField`, `Select`, `TextField` (with its error, and a show button for passwords),
`Tabs`, `Dialog`, `ConfirmDialog`, `Menu`, `PointMenu` (at a point, for a right-click or a long press), `Tooltip`, `Toast`, `Spinner`, `EmptyState`,
`SortableList` (rows to pick and to drag to another place). Use bits-ui for behaviour, lucide for icons.

`NumberField`, `Slider` and `ColorField` report one user change as `onpreview` (many), then `oncommit` or `oncancel`
(once). Cancel calls `onpreview` with the old value first. Escape cancels, and a `Slider` that goes away commits.
Show messages with `toasts.show(message, action?)`.

An entry of a menu can be a group of choices with one that is on (`MenuChoices`), each with a line that explains it.

`NumberField` with `mixed` says "Mixed" until a number is typed. `format` and `parse` replace `unit`, such as for lengths.
A `Slider` with `mixed` also reports a key or a reset that lands on the value it shows.

`SortableList` changes nothing itself: `onmove(keys, index)` gives the rows that move and their place among the others, 0 at
the top. A button in its rows takes the `tabindex` that the `actions` snippet gets, because Tab stops at one row only.

## Wording

- Buttons say what happens: "Remove background", "Download PNG". A finished action uses the same verb: "Background removed".
- Errors say what went wrong and what to do: "This photo is larger than 25 MB. Choose a smaller one."
- Say "photo", "PNG", "design", "shape", "layer", and for text "thickness", not "weight". Do not show "asset", "node", "document" or "mask".
