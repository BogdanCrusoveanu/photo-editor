# 093 · Security hardening

**Needs:** 012, 081 · **Read:** `api.md`, `architecture.md § Configuration` · **Files:** `backend/`, `frontend/vite.config.ts`, CI

## Goal

The app can be put on the internet with its accounts and private photos.

## Build

- Headers for all answers: `X-Content-Type-Options`, `Referrer-Policy: same-origin`, `frame-ancestors 'none'`,
  `Strict-Transport-Security` when cookies are secure.
- Content Security Policy without `unsafe-inline` for scripts. SvelteKit puts a small inline script into `200.html`: use its
  `csp` option in hash mode and check that the built `200.html` really contains the policy. The app needs `blob:` and
  `data:` for images and `blob:` for workers.
- One table-driven test calls **every** route signed out (401) and as another user (404). A new route without an entry fails.
- Limits: mask requests per user, uploads per user and minute, 30 s for reading a request body.
- Check: no secrets, emails or file names in logs; error answers show no internals; paths cannot leave the data folder.
- `cargo audit` and `npm audit --omit=dev` in CI, weekly and on lock file changes.

## Done when

- [ ] The app works with the policy active and the browser console shows no violations
- [ ] The route table test passes
- [ ] Broken images (truncated, wrong header, 200 random byte changes of a valid file) never crash the server
