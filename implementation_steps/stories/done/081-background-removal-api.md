# 081 · Background removal: backend

**Needs:** 020 · **Read:** `api.md § Cutout`; `stack.md § Traps` (ort) · **Files:** `backend/src/cutout/`, `scripts/fetch-model.mjs`

## Goal

The server finds the main subject of a photo and returns a mask. It works without any paid or external service.

## Model

ISNet general use, Apache-2.0 (github.com/xuebinqin/DIS), ONNX file from the rembg project, 178,648,008 bytes:

- URL: `https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx`
- SHA-256: `60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a` (computed from the download on 2026-12-22)

## Build

- Add `ort` and `ndarray` to `Cargo.toml`.
- `fetch-model.mjs`: download to `data/models/`, check size and hash, delete the file if they do not match. Skip if present.
- Load the model on first use and keep it. Model missing or broken: log it, answer `CUTOUT_UNAVAILABLE`, and
  `cutoutAvailable: false` in health. The server still starts.
- Steps, the same as rembg uses for this model:
  1. Decode, apply orientation, convert to RGB. Put transparent pixels on white first.
  2. Resize to 1024 × 1024 without keeping the ratio (Lanczos).
  3. Divide by the largest value in the image (at least 1e-6), then subtract 0.5. Order: batch, channel, height, width, f32.
  4. Run. Take the first output, channel 0. Read input and output names from the session; do not hard-code them.
  5. Scale to 0..1 with its own minimum and maximum. If they are equal, return an empty mask.
  6. Resize to the size of the image that was sent (Lanczos), write as 8-bit grey PNG.
- One run at a time (`run` needs `&mut`), in `spawn_blocking`. Up to 4 requests wait, further ones get `CUTOUT_BUSY`.
- Check the image with the functions from story 020 and the smaller limits for masks. Work in memory only: neither image nor
  mask is written to disk or logged.
- Log the duration, and write the time and memory measured on the development PC into Notes.

## Done when

- [x] Test with the model (ignored by default, runs with `--ignored`): a photo with a clear subject has a mean mask value
      over 200 inside it and under 30 in the background
- [x] Mask size equals the image size for landscape, portrait and an EXIF-rotated photo
- [x] The data folder is unchanged after a request
- [x] Tests without the model: 503, health false, everything else works
- [x] The server answers other requests normally while a mask is computed

## Notes

- Measured (i5-12400F, 4 threads, 2048 × 2048 JPEG): release 1.5 s (first 2.0 s with loading), debug 6.8 s.
- Memory: 213 MB after a mask, peak 858 MB. The CPU memory arena is off, with it 1.4 GB stayed in use.
- `cutoutAvailable` is true for a broken file until the first request has tried to load it.
- Also changed: `assets/decode.rs` (shared checks), state, health, start-up log; test photo in `tests/fixtures/` (CC0).
