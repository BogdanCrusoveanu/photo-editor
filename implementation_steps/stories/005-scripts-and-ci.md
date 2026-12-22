# 005 · Dev and check scripts, CI

**Needs:** 003, 004 · **Read:** `stack.md § Commands` · **Files:** `scripts/`, `.github/workflows/ci.yml`

## Goal

One command runs the app in development and one command runs every check, with output short enough for agents.

## Build

- Plain Node scripts without dependencies, working on Windows, macOS and Linux.
- `scripts/dev.mjs`: starts backend (`APP_COOKIE_SECURE=false`) and Vite together, prefixes their output, and stops both
  on Ctrl+C or when one of them exits.
- `scripts/check.mjs [be|fe]`:
  - Backend, one after another because they share a build lock: `cargo fmt --check`, clippy with `-D warnings`,
    `cargo test`, `db-prepare.mjs --check`.
  - Frontend, in parallel: `check`, `lint`, `test`. Then `build`, because it writes the same folder as `check`.
  - Backend and frontend run at the same time.
  - Print one line per passed check, and only the last 60 lines of a failed one. Exit code 1 if anything failed.
  - Fail if `cargo test` changed `frontend/src/lib/api/generated`: those types must be committed.
- CI on push and pull request, Ubuntu, separate backend and frontend jobs, with cargo and npm caches.

## Done when

- [ ] `node scripts/dev.mjs` serves the page on http://localhost:5173, and `/api/health` works through it
- [ ] Ctrl+C leaves no process running
- [ ] `node scripts/check.mjs` passes, and prints under 20 lines when everything is fine
- [ ] A deliberate type error makes it exit with 1 and show that error
