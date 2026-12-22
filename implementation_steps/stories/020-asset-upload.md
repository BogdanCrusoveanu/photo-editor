# 020 · Upload, store and serve photos

**Needs:** 010 · **Read:** `api.md § Errors`, `§ Limits`, `§ Assets`; `database.md § Files`
**Files:** `backend/src/assets/`, `backend/tests/assets.rs`

## Goal

A signed-in user can upload a photo and get it back, unchanged and private.

## Build

- Read the multipart body in chunks and stop at the size limit. Compute SHA-256 while reading.
- `decode.rs`: find the type from the bytes, not from the name or header. Read width and height **before** decoding pixels
  and refuse images over the limit, so a small file cannot expand to gigabytes. Set `image::Limits` too.
- Apply EXIF orientation to get the stored width and height (`decoder.orientation()`, `apply_orientation`).
  Keep the original bytes as they are.
- Thumbnail: 400 px longest side, lossless WebP, keeps transparency.
- Decode in `spawn_blocking`, at most 2 at once.
- `name`: as sent, otherwise the file name without its ending, trimmed and cut to 120 characters. Fill `name_key` with the
  function described in story 021; create it here.
- `kind: upload` with the same user and hash: return the existing asset with 200. A `cutout` always gets a new row. Another user's identical file is never revealed.
- Check the quota before writing. `sourceAssetId` must belong to the user.
- `storage.rs` has all path building and follows the write and delete order in `database.md`.
- Serving: content type from the database, `X-Content-Type-Options: nosniff`, the cache header, `ETag` from the hash,
  streamed from disk.

## Done when

- [x] Tests with small fixtures: PNG with transparency, JPEG, WebP, JPEG with EXIF orientation 6 (width and height swapped)
- [x] Tests: text file renamed to `.png` 415; over 25 MB 413; header claiming 50,000 × 50,000 px 413 without high memory
      use; over quota 413; another user's photo 404; the same file twice gives one row
- [x] The downloaded bytes equal the uploaded bytes

## Notes

- Also changed `state.rs` (decode limit), `lib.rs`, `error.rs` and `auth/routes.rs` (shares the storage sum).
- Added `tokio-util` to stream files, and tokio's `io-util` to write them.
- 25 MB means 25 × 1024 × 1024 bytes. An empty name with no usable file name becomes "Photo".
- `GET /api/assets/{id}` is included here, as no other story names it.
