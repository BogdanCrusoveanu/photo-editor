# 021 · List, search, rename and delete photos

**Needs:** 020, 030 · **Read:** `api.md § Assets`; `database.md § Schema`
**Files:** `backend/src/assets/`, `backend/tests/assets.rs`

## Goal

Photos and saved PNGs can be listed, found by name, renamed and cleaned up, without breaking designs that use them.

## Build

- List newest first with a cursor made of `created_at` and `id` of the last row, base64url encoded. `limit` 1 to 100.
  A broken cursor gives `BAD_REQUEST`. Optional filter `kind`.
- Search `q`: split into words, at most 5. Every word must appear somewhere in the name, in any order. Compare with
  `name_key`, using `instr`, so `%` and `_` need no escaping.
- `name_key(name)` is one Rust function used for storing and for searching: lower case, accents removed (NFD, then drop
  combining marks, crate `unicode-normalization`). So "floare" finds "Floare roșie" and "rosie" finds it too.
- Rename changes `name` and `name_key` together.
- Delete: if the foreign key in `design_assets` blocks it, answer `ASSET_IN_USE` with the number of designs in the
  message. Otherwise remove the row, then the files. A file that is already missing is not an error.

## Done when

- [x] Tests: 120 photos read in pages of 50 with no gap or repeat, also when several share one timestamp, and with a filter
- [x] Tests for search: other capitals, accents on either side, two words in the other order, `%`, no result, only spaces
- [x] Tests: another user's photos never appear in a search; renaming to an empty name gives 422
- [x] Tests: deleting a used photo gives 409 and keeps it; after deleting the design it works
- [x] Deleting an original keeps its cutout, with `sourceAssetId` now null

## Notes

- Built before 030: the tables exist already, so the delete tests add the design rows with SQL.
- Also changed `error.rs` (`ASSET_IN_USE` carries the number of designs) and added the crate `base64`.
