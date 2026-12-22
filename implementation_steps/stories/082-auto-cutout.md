# 082 · Background removal: PNG creator

**Needs:** 080, 081 · **Read:** `api.md § Cutout` and `§ Errors`; `ui.md § Wording`
**Files:** `frontend/src/lib/cutout/{autoMask.ts,edges.ts,CutoutToolbar.svelte}`

## Goal

One button turns a photo into a cutout with a transparent background.

## Build

- `getMask(image, signal)` in `autoMask.ts`: sends a copy of at most 1600 px as JPEG (transparent parts on white), scales the
  returned mask smoothly to the size of the image, and remembers it for that image. Stories 085 and 087 use it too.
- "Remove background" is the main button once an image is loaded. It sets the result as `mask` in one undo step. Combine it
  with the current mask by taking the smaller value, so earlier erasing stays.
- Say next to the button that a small copy is sent to this server and not stored.
- Progress text with "Cancel". The page stays usable. Ignore an answer that arrives after cancel or a new image.
- Edge settings, applied without another request: **Soft edge** 0 to 10 px, **Shrink or grow** -10 to 10 px.
- Clean the colour fringe: for half-transparent edge pixels, take the colour from the nearest fully kept pixel.
- Before and after: hold X, or a slider across the picture.
- `cutoutAvailable: false`: hide the button and point to the brush and wand.

## Done when

- [ ] Paste a portrait, press the button, download: transparent background, no visible halo on black and on white
- [ ] Undo brings the full photo back; pressing the button again needs no new request
- [ ] `CUTOUT_BUSY` and no connection show a message with "Try again" and lose nothing
- [ ] Tests for feather, grow, shrink and fringe cleaning on small hand-made masks
