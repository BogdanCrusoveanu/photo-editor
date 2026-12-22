# 004 · Database and migrations

**Needs:** 002 · **Read:** `database.md`, `stack.md § Traps` (sqlx)
**Files:** `backend/migrations/`, `backend/src/db.rs`, `backend/tests/common/`, `scripts/db-prepare.mjs`

## Goal

The server creates and upgrades its SQLite database at start, and tests get their own empty database.

## Build

- `migrations/0001_init.sql` with the schema from `database.md`.
- `db.rs`: `connect(data_dir)` creates the folder, opens the pool with the listed settings and runs `sqlx::migrate!()`.
  Add `db: SqlitePool` to `AppState`.
- `db::now_ms()` and `db::new_id()` (UUID v7) as the only sources for times and ids.
- `tests/common/mod.rs`: `TestApp::new()` starts `build_app` on a temporary folder with a real file database. Each test gets
  its own. Keep cookies between requests, and use a real port, so the client address needed for rate limits exists.
- `scripts/db-prepare.mjs`: make a temporary database, run the migrations, run `cargo sqlx prepare -- --all-targets` with
  `DATABASE_URL` set for that command only, then delete the database. With `--check`, fail if `.sqlx` is out of date.

## Done when

- [x] Starting twice in a row works; the second start changes nothing
- [x] Tests: foreign keys are enforced, `journal_mode` is `wal`, deleting a user removes their designs, assets and
      `design_assets` rows in one statement
- [x] `cargo build` works without any database present

## Notes

- Added `backend/build.rs`, so a new migration is compiled in, and `.gitattributes`, so checksums match on Windows.
- `TestApp` replaced `common::server()`. Its folder is under `target/tmp`: Windows cannot delete an open database.
- `db-prepare.mjs --check` also fails on unused `.sqlx` files, which sqlx itself only warns about.
