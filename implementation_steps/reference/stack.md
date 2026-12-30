# Stack

Checked on 2026-12-22. The frontend set was installed, built, linted, type-checked and tested together.
The backend set, without the crates marked with a story number, compiled and passed its tests on Rust 1.100.1.

## Frontend

Node 22.17 or newer, npm.

| Package | Version |
|---|---|
| svelte / @sveltejs/kit / @sveltejs/adapter-static | 5.63.0 / 3.6.0 / 4.0.2 |
| @sveltejs/vite-plugin-svelte / vite | 7.4.0 / 8.4.5 |
| typescript | **6.0.3** |
| svelte-check / vitest / @playwright/test | 4.8.2 / 5.1.2 / 1.66.1 |
| eslint / typescript-eslint / eslint-plugin-svelte | 10.17.0 / 8.77.0 / 3.24.1 |
| prettier / prettier-plugin-svelte | 3.10.3 / 4.2.0 |
| tailwindcss + @tailwindcss/vite | 4.3.5 |
| konva | 10.14.0 |
| bits-ui / @lucide/svelte / zod | 2.24.3 / 1.95.0 / 4.6.7 |
| @fontsource-variable/* (story 060) | 5.3.x, not part of the tested set |

## Backend

Rust stable, 1.94 or newer (sqlx needs it), edition 2024.

```toml
[dependencies]
argon2 = "0.6"
axum = { version = "0.8.9", features = ["multipart", "macros"] }
base64 = "0.22"                 # list cursors
image = { version = "0.25.10", default-features = false, features = ["jpeg", "png", "webp"] }
ndarray = "0.17"                # story 081
ort = "=2.0.0-rc.15"            # story 081; pre-release, so pinned exactly
serde = { version = "1", features = ["derive"] }
serde_json = { version = "1", features = ["float_roundtrip"] }   # a saved design reopens with the same numbers
sha2 = "0.10"
sqlx = { version = "0.9.1", default-features = false, features = ["runtime-tokio", "sqlite", "macros", "migrate"] }
thiserror = "2"
time = "0.3"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "fs", "io-util", "net", "signal", "sync", "time"] }
tokio-util = { version = "0.7", features = ["io"] }   # streams stored files into responses
tower-http = { version = "0.7.1", features = ["csrf", "fs", "trace", "limit", "set-header", "compression-gzip"] }
tower-sessions = "0.15"
tower-sessions-sqlx-store = { version = "0.16", features = ["sqlite"] }
tower_governor = "0.8"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }
ts-rs = "12"
ttf-parser = "0.25"             # story 063; not part of the checked set
unicode-normalization = "0.1"
uuid = { version = "1", features = ["v4", "v7"] }   # v4: reset passwords

[dev-dependencies]
axum-test = "21"
tempfile = "3"

# Hashing a password takes seconds without optimisation, which is too slow to run and to test.
[profile.dev.package.argon2]
opt-level = 3
[profile.dev.package.blake2]
opt-level = 3
```

## Traps

These packages changed recently. Follow this list over what you remember.

**SvelteKit 3**
- There is no `svelte.config.js`. Options go into `sveltekit({ ... })` in `vite.config.ts`.
- `$lib` is gone. Use `#lib/...` from `imports` in `package.json`, with the file extension: `#lib/doc/geometry.ts`.
- `tsconfig.json` extends `$app/tsconfig`. Use `$app/state`, not `$app/stores`.
- `resolve('/design/[id]', { id })` takes a route id with a leading `/`. A plain path has none: `resolve('login')`.
- `goto` options are now `replace`, `reset: false` and `refreshAll`.

**npm `overrides`**: `runed` (under bits-ui) still names SvelteKit 2 as an optional peer. The override in
`frontend/package.json` points it at SvelteKit 3; without it npm also installs a vulnerable SvelteKit 2.

**TypeScript** stays on 6.0.x: typescript-eslint 8 does not accept 6.1 or later, and SvelteKit 3 needs at least 6.0.

**sqlx 0.9**
- `sqlx::query(...)` takes only string literals. Prefer the `query!` and `query_as!` macros.
- After changing any query or migration, run `node scripts/db-prepare.mjs` and commit `backend/.sqlx`.

**argon2 0.6**: no manual salt.
```rust
use argon2::{Argon2, password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash}};
let stored = Argon2::default().hash_password(password.as_bytes())?.to_string();
let ok = Argon2::default().verify_password(password.as_bytes(), &PasswordHash::new(&stored)?).is_ok();
```

**ort 2.0.0-rc.15**: a session needs an environment. Keep the environment alive: ort holds only a weak reference.
```rust
let env = ort::init().build()?;
let mut session = ort::session::Session::builder(&env)?.with_intra_threads(n)?.commit_from_file(path)?;
let out = session.run(ort::inputs![ort::value::Tensor::from_array(array4)?])?;   // needs &mut session
let (shape, data) = out[0].try_extract_tensor::<f32>()?;
```
- A process can build only one environment, so it lives in a `static` (`cutout/model.rs`), not in one app state.
- ONNX Runtime logs hundreds of lines at `info`: the default log filter is `info,ort=warn`.
- The CPU memory arena is off: with it the server kept 1.4 GB after a mask, without it 0.2 GB, at the same speed.

**tower_governor 0.8**: `per_second(n)` means one new request allowed every `n` seconds, not `n` per second.
It needs `into_make_service_with_connect_info::<SocketAddr>()`.

**ts-rs 12**: `i64` becomes `bigint` unless `TS_RS_LARGE_INT = "number"` is set (story 002).

**Do not add**
- `utoipa-swagger-ui`: needs `time` below 0.3.52, the session store needs 0.3.55 or newer.
- `openapi-typescript`: supports TypeScript 5 only. Types come from ts-rs.
- `@imgly/background-removal` (AGPL) and BRIA RMBG models (paid for commercial use): they do not fit this MIT project.

**Windows**: `link: extra operand` or `link.exe not found` means the C++ build tools are missing (story 001).

## Commands

| Task | Command (from the repository root) |
|---|---|
| Run everything in development | `node scripts/dev.mjs` |
| Stop what is still running and start again | `node scripts/restart.mjs` |
| All checks, short output | `node scripts/check.mjs` (`be` or `fe` for one side) |
| Backend checks by hand | in `backend/`: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` |
| Frontend checks by hand | in `frontend/`: `npm run check`, `npm run lint`, `npm test` |
| Get the background removal model (once) | `node scripts/fetch-model.mjs` |
| Tests that need the model | in `backend/`: `cargo test --test cutout -- --ignored` |
| Refresh sqlx metadata | `node scripts/db-prepare.mjs` |
| Regenerate TypeScript types | `cargo test` in `backend/` |
| End-to-end tests | `npm run e2e` in `frontend/` |
