# 006 · Design tokens and base components

**Needs:** 003 · **Read:** `ui.md` · **Files:** `frontend/src/lib/ui/`, `frontend/src/routes/dev/ui/`

## Goal

A small, accessible component set, so later stories only assemble screens.

## Build

- `tokens.css` with light and dark values; the theme switch stores `system | light | dark` in `localStorage`.
- The components listed in `ui.md § Components`. Behaviour that is easy to get wrong:
  - `NumberField`: typing, arrow keys (Shift = 10), dragging the label, unit suffix, min and max. Accepts simple sums such
    as `1080/2`. Emits `preview` while changing and `commit` on Enter, blur or release. Escape restores the old value.
  - `Slider`: the same `preview` and `commit` events. Double-click resets to the default.
  - `ColorField`: colour area, hue, opacity, hex input, recent colours, and the browser's eyedropper where it exists.
  - `Toast`: message, optional action such as "Undo", hides after 5 s, stays while hovered or focused.
  - `ConfirmDialog`: the confirm button says the action ("Delete design"), never "OK".
- `/dev/ui` shows every component in every state. Exclude it from the production build.

## Done when

- [x] Every component works with the keyboard alone and shows a clear focus ring
- [x] Both themes look right on `/dev/ui`
- [x] Unit tests cover NumberField parsing: `12`, `12,5`, `1080/2`, `abc`, values outside the limits

## Notes

- `Slider` is a native range input, not bits-ui, so a held key commits once. Delete or Backspace also resets.
- `NumberField`, `Slider` and `ColorField` also have `oncancel`, to match the editor store's `cancel()`.
- A double-click on a slider track commits the clicked value, then the default: two undo steps.
- The root layout sets up `<Toaster />` and the theme; shared control styles are in `lib/ui/controls.css`.
