# 030 · Designs API

**Needs:** 020 · **Read:** `api.md § Errors`, `§ Limits`, `§ Designs`; `database.md § Schema`
**Files:** `backend/src/designs/`, `backend/tests/designs.rs`

## Goal

Designs can be created, listed, opened, saved, renamed, duplicated and deleted, and two tabs cannot silently overwrite
each other.

## Build

- `doc.rs`: read `doc` as `serde_json::Value`. Check `version` (1), `width` and `height`, item count, and the size limit.
  Collect `items[].content.assetId` where `kind` is `photo`. Do not copy the full TypeScript model into Rust.
- Every asset id must belong to the user, otherwise `VALIDATION_FAILED` naming the missing id.
- Save in one transaction: `UPDATE … SET revision = revision + 1 WHERE id = ? AND user_id = ? AND revision = ?`. No row
  changed means 404 or `REVISION_CONFLICT`. Then replace the rows in `design_assets`.
- Duplicate copies document, `design_assets` and thumbnail, with a new id and revision 1.
- Thumbnail upload: decode, shrink to 512 px at most, encode again as PNG. Never store the bytes as sent.
- Lists return summaries without `doc`.

## Done when

- [x] Tests: full life cycle; saving with an old revision gives 409 and keeps the newer document; two saves at the same
      moment give one success and one 409
- [x] Tests: a photo of another user 422; 501 items 422; document over 2 MB 413; another user's design 404 on every call
- [x] `design_assets` matches the document after adding and removing photos

## Notes

- Also outside the listed files: `page.rs` (paging shared with assets), unique `.tmp` names in `assets/storage.rs`.
- `serde_json` has `float_roundtrip`, so a saved document reopens with the same numbers.
