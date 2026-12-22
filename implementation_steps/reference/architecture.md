# Architecture

## Overview

One Rust server serves the JSON API under `/api` and the built frontend for everything else, so there is one origin,
one cookie and no CORS. In development, Vite serves the frontend on port 5173 and proxies `/api` to port 3000.

- **The browser** does all editing, rendering and export. A design is a JSON document.
- **The server** owns accounts, stored photos, saved designs and AI background removal.

## Folders

```
backend/
  .cargo/config.toml     ts-rs output settings
  .sqlx/                 query metadata, committed
  migrations/            0001_init.sql, ...
  src/main.rs            command line: serve (default), reset-password
  src/lib.rs             build_app(state) -> Router, used by main and tests
  src/{config,db,error,state}.rs
  src/auth/              passwords, session user extractor, routes
  src/assets/            decoding, file storage, routes
  src/designs/           routes, reading asset ids out of a document
  src/cutout/            AI model, route
  src/fonts/             fonts added by users
  tests/                 one file per area, common/mod.rs with helpers
frontend/
  src/routes/            login, register, (app)/ dashboard, png, pngs, account; design/[id] editor
  src/lib/api/           client.ts; generated/ (from Rust, never edited by hand)
  src/lib/doc/           document types, validation, geometry, pure edits
  src/lib/editor/        state, undo, render/, tools/, panels/, shortcuts
  src/lib/cutout/        PNG creator: mask, brush, wand, suggestions, workers
  src/lib/library/       photo and PNG lists with search, for My PNGs and the editor
  src/lib/fonts/         built-in and own fonts
  src/lib/intake/        paste, drop, file picker, upload
  src/lib/ui/            base components and tokens
  tests/e2e/             Playwright
scripts/                 dev.mjs, check.mjs, db-prepare.mjs, fetch-model.mjs
data/                    git-ignored: app.db, assets/, thumbs/, fonts/, models/
```

## Boundaries

- `lib/doc` is plain TypeScript: no Svelte, no Konva, no DOM. Every rule about designs is tested here.
- Only `lib/editor/render` imports Konva. The document never holds Konva objects.
- Only `lib/api/client.ts` calls `fetch`.
- Rust route handlers stay thin. Every query on user data filters by `user_id`.
- Slow or CPU-heavy work in Rust (hashing, decoding, AI) runs in `tokio::task::spawn_blocking`.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `APP_BIND` | `127.0.0.1:3000` | Listen address |
| `APP_DATA_DIR` | `data` | Database, photos, model. Relative to the working directory; `scripts/dev.mjs` uses `data/` at the root |
| `APP_STATIC_DIR` | `frontend/build` | Built frontend |
| `APP_COOKIE_SECURE` | `true` | `scripts/dev.mjs` sets `false` for plain HTTP |
| `APP_TRUST_PROXY` | `false` | Read the client address from proxy headers |
| `APP_REGISTRATION` | `open` | `closed` stops new accounts |
| `APP_USER_QUOTA_MB` | `2048` | Photo storage per user |
| `APP_CUTOUT_THREADS` | `4` | CPU threads for background removal |

Do not name any variable `DATABASE_URL`: sqlx reads it at compile time.

## Decisions

| Decision | Why |
|---|---|
| Client-rendered SvelteKit, no Node server | The editor needs the browser anyway; deployment is one binary plus static files |
| Konva with one custom shape per item | Gives selection handles, hit testing and dragging; our own draw function keeps screen and export identical |
| Undo keeps earlier documents | Documents are small and share unchanged parts, so it is simple and cannot drift |
| AI cutout runs on the server in Rust | One model file instead of a 179 MB download per visitor. Only a small copy is sent, and it is not stored |
| Detected shapes are suggestions | Detection can be wrong, so nothing changes until the user accepts |
| Cookie sessions, not JWT | Can be revoked, and JavaScript cannot read them |
| Shapes are a property of a photo | "Circle photo" is a photo with shape `ellipse`, so any photo can change shape at any time |
