# 060 · Text: font, colour, size, thickness

**Needs:** 054 · **Read:** `document-model.md § Types`; `editor-engine.md § State` and `§ Export`
**Files:** `frontend/src/lib/editor/{tools/text.ts,render/drawText.ts,panels/TextSection.svelte}`, `frontend/src/lib/fonts/`

## Goal

Users can add text to a design and choose its font, colour, size and thickness.

## Build

**Text on the canvas**
- `layoutText(measure, item)` (pure, measuring function passed in): breaks lines at the item's width, keeps manual line
  breaks, splits words that are too long, returns lines and total height. The height of a text item always follows from it.
- Side handles change the width and wrap again. Corner handles scale `size`.
- Editing: a `<textarea>` placed exactly over the item with the same font, zoom and rotation. Escape or a click outside
  finishes. An empty text is removed. One editing session is one undo entry.

**Text section in the properties panel**
- **Font**: a list with search, each name shown in its own font, latest used on top. Load a font when its row appears.
- **Colour**: `ColorField` with opacity, plus the colours already used in the design.
- **Size**: 4 to 2000 px, with quick choices 16, 24, 32, 48, 72, 96, 144.
- **Thickness**: slider from the font's thinnest to its boldest `weight`, in steps of 10. A font with fixed weights offers
  only those. With one weight the slider is off and says why. Never let the browser fake a bold.
- **Outline**: thickness 0 to 100 px and colour. Draw it first with double width and round joins, then the letters on top, so
  letters do not get thinner.
- Bold (Mod+B, switches between 400 and 700, or the nearest the font has), italic (Mod+I), alignment, line height.

**Built-in fonts**, hosted with the app through `@fontsource-variable/{id}`, all with Romanian letters (`latin-ext`):

| Kind | Fonts (package id, weights) |
|---|---|
| Plain | inter 100-900, montserrat 100-900, raleway 100-900, nunito 200-900, oswald 200-700 |
| With serifs | playfair-display 400-900, lora 400-700, roboto-slab 100-900, cinzel 400-900 |
| Decorative | dancing-script 400-700, caveat 400-700, fredoka 300-700, comfortaa 300-700 |
| Fixed width | jetbrains-mono 100-800 |

- `lib/fonts/registry.ts`: `listFonts()`, `loadFont(ref, weight, italic)` using `document.fonts.load`, and the fallback.
  Story 063 adds the user's own fonts here. Drawing and export wait for it.
- If a font is missing, draw with Inter, keep the font in the document, and show "Font not found" in the text section.

## Not here

- The user's own fonts: story 063. Several colours or fonts inside one text: backlog.

## Done when

- [x] Tests for wrapping: long word, several spaces, empty lines, Romanian and other accented letters, emoji, Arabic
- [x] Every change of font, colour, size, thickness and outline shows at once and is one undo entry
- [x] Switching from Inter 900 to Lora gives 700, and the slider shows Lora's range
- [x] Text does not jump by more than 1 px between editing and finished
- [x] A freshly loaded page exports with the right font and thickness

## Notes

- There is no export yet: a freshly loaded page was checked by loading the fonts and drawing with `drawItem`. 070 has the rest.
- The textarea's letters are see-through and the canvas draws under it, so nothing changes when editing ends.
- Italic is off for fonts without one. A text has no height handles, and its H field is disabled.
- `@fontsource-variable` is pinned to 5.3.x, as in `stack.md`. Also new: `lib/doc/textItems.ts`, `textLayout.ts`, `TextEditor.svelte`.
