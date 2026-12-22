# 090 · End-to-end tests

**Needs:** 057, 059, 063, 070, 085, 087 · **Read:** `architecture.md § Configuration`; `stack.md § Commands`
**Files:** `frontend/tests/e2e/`, `frontend/playwright.config.ts`, CI

## Goal

The main journeys are checked in real browsers before every merge.

## Build

- Start the real server with a temporary data folder and the built frontend. No fake API. Every test has its own user.
- Expose the store as `window.__editor` in test builds only, to check documents. Drive the interface with real clicks and keys.
- Journeys:
  1. Sign up, create a circle design, paste a photo, export; check size and transparent corners of the file.
  2. Add three photos, lock one, move the others, undo everything, redo everything, reload.
  3. Collage with six photos, change the gap, export.
  4. PNG creator: paste a logo on white, accept the suggestion, name it, save, find it by search in My PNGs, download it, use it
     in a design.
  5. The same design in two tabs: conflict dialog, both versions kept.
  6. Text with an own font, colour, size and thickness; reload and export.
  7. Keyboard only: create, add, move, layer, delete, undo.
- One exception to the real API: the test answers the mask request and `cutoutAvailable` itself, so CI needs no model.
- Chromium and Firefox for all, WebKit for 1 and 4. Run in parallel, keep a trace on failure.

## Done when

- [ ] `npm run e2e` passes three times in a row on the development PC and in CI
- [ ] No fixed waiting times in the tests
