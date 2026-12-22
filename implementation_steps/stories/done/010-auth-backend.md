# 010 · Register, log in, log out: backend

**Needs:** 004 · **Read:** `api.md § Errors`, `§ Limits`, `§ Auth`; `stack.md § Traps` (argon2, tower_governor)
**Files:** `backend/src/auth/`, `backend/tests/auth.rs`

## Goal

People can create an account and stay signed in through a secure cookie.

## Build

- `password.rs`: hash and verify with Argon2id defaults inside `spawn_blocking`. Allow at most 4 at once with a semaphore.
- Register: trim and lower-case the email, check it has one `@` with text on both sides, check the length limits.
  Rely on the unique index for `EMAIL_TAKEN`, not on a query before the insert.
- Login: for an unknown email, verify against a fixed dummy hash, so both cases take the same time. Both answer
  `INVALID_CREDENTIALS` with the same text.
- Sessions: `SessionManagerLayer` with `SqliteStore`, cookie name `pe_session`, HttpOnly, SameSite=Lax, Secure from
  config, 30 days since last use. Call `session.cycle_id()` on login and register. Logout uses `flush()`.
- Store `user_id` and `session_epoch` in the session. The `AuthUser` extractor loads the user, compares the epoch and
  answers 401 if either fails.
- Delete expired sessions hourly in the background (`ExpiredDeletion::delete_expired`).
- Rate limit on login and register only. Use `PeerIpKeyExtractor`, or `SmartIpKeyExtractor` when `APP_TRUST_PROXY` is on.
  Turn its error into `RATE_LIMITED` with a `Retry-After` header.
- Never log passwords, cookies or request bodies.

## Done when

- [x] Tests: register → `me` → logout → `me` gives 401; email in capitals logs in; duplicate email 409; short password 422;
      wrong password and unknown email give identical answers; the 11th quick login gives 429; closed registration 403
- [x] The session id changes on login
- [x] The database holds only an `$argon2id$` hash

## Notes

- "30 days since last use" counts whole days: a session is re-saved on its first request of each day.
- `db::connect` creates the session table, and `lib.rs` puts the session layer on all of `/api`.
