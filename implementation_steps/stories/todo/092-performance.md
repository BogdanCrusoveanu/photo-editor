# 092 · Performance

**Needs:** 061, 070 · **Read:** `editor-engine.md § Rendering items` and `§ Images`
**Files:** `frontend/src/lib/editor/render/`, `backend/src/assets/`, `scripts/seed-heavy.mjs`

## Goal

The editor stays quick with large photos and full designs. Measure first, then change only what misses a target.

## Targets (normal laptop, Chromium)

| What | Target |
|---|---|
| Dragging, 100 items with 12-megapixel photos | 50 frames per second |
| Opening a saved design with 20 photos | under 2 s from a local server |
| Undo | under 50 ms |
| Export of 4000 × 4000 px with 20 photos | under 5 s |
| Memory with 30 photos of 12 megapixels | under 1.5 GB |
| JavaScript for the dashboard | under 150 KB gzip, without Konva |

## Build

- `seed-heavy.mjs` creates the test account and designs. Write the numbers before and after into Notes.
- Expected first step: `GET /api/assets/{id}/file?size=2048`, a smaller stored copy for the screen. Export and strong zoom
  load the original. Update `api.md` and `database.md`.
- Other options: `createImageBitmap` for decoding, cached layers for items that are not moving, loading the editor code only
  on its route.

## Done when

- [ ] Every target is met, or the miss is explained in Notes with a new story
- [ ] Before and after numbers are written down
- [ ] Exports still use the full-size photos (test compares pixels)
