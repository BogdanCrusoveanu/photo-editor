# 002 · Backend skeleton

**Needs:** 001 · **Read:** `architecture.md`, `stack.md § Backend` and `§ Traps`, `api.md § Errors` and `§ Health`
**Files:** `backend/`

## Goal

A Rust server that answers `/api/health`, serves the built frontend and reports errors in one format.

## Build

- `cargo init backend --name photo-editor`, edition 2024, `rust-version = "1.94"`. Leave out the crates that
  `stack.md` marks with a story number; that story adds them. Commit `Cargo.lock`.
- `config.rs`: read the variables from `architecture.md § Configuration`. An invalid value stops the start with a message
  naming the variable.
- `state.rs`: `AppState { config }`, cheap to clone. Later stories add fields.
- `error.rs`: `ApiError` enum with `thiserror` and `IntoResponse`, one variant per code in the API reference.
  `Internal` logs the cause and returns only a general message. Turn axum's JSON, path and body-size rejections into this
  format too.
- `lib.rs`: `build_app(state) -> Router`. Routes under `/api`; an unknown `/api` path gives a JSON 404. Everything else is
  `ServeDir::new(static_dir).fallback(ServeFile::new("200.html"))`, which must answer status 200.
- Layers: `TraceLayer`, gzip for text types only, `CsrfLayer` from tower-http with its rejection turned into
  `CROSS_SITE_REQUEST`.
- `main.rs`: tracing with `RUST_LOG` (default `info`), graceful stop on Ctrl+C,
  `into_make_service_with_connect_info::<SocketAddr>()`.
- `.cargo/config.toml`, so generated types land in the frontend:

```toml
[env]
TS_RS_EXPORT_DIR = { value = "../frontend/src/lib/api/generated", relative = true }
TS_RS_IMPORT_EXTENSION = "ts"
TS_RS_LARGE_INT = "number"
```

- This is the first real compile of the pinned versions. If one has to change, update `stack.md` in the same commit.

## Done when

- [x] `cargo run` starts, and `/api/health` returns `{"status":"ok","cutoutAvailable":false}`
- [x] Tests: health, JSON 404 under `/api`, unknown page returns `200.html` with status 200, cross-site POST returns 403,
      a body that is not JSON returns `BAD_REQUEST` in the shared format
- [x] `cargo clippy --all-targets -- -D warnings` is clean

## Notes

- Handlers take `ApiJson`, `ApiPath` and `ApiQuery` from `error.rs`, so rejections use the shared format.
- A wrong method under `/api` answers `NOT_FOUND`; `/api/` needs its own route.
- Run cargo from `backend/`, or `.cargo/config.toml` is not read.
- Cargo warns about dependencies that later stories will use.
