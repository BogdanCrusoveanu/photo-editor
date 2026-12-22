# 012 · Account settings and password reset command

**Needs:** 011 · **Read:** `api.md § Account`; `database.md § Files`
**Files:** `backend/src/auth/account.rs`, `backend/src/main.rs`, `frontend/src/routes/(app)/account/`

## Goal

Users can change their name and password or delete their account. The operator can reset a forgotten password.

## Build

- The three account endpoints. Changing the password raises `session_epoch` and puts the new value in the current session,
  so only the other sessions end.
- Deleting: check the password, delete the user row (the rest cascades), then every per-user folder listed in
  `database.md § Files`, then end the session.
- Command `photo-editor reset-password <email>`: print a random new password once and raise `session_epoch`.
- Account page: name, change password, theme, storage used (sum of `byte_size` over photos and fonts, added to the `me` answer as
  `storageUsed` and `storageQuota`; update `api.md`), delete account behind a dialog that asks for the password.

## Done when

- [x] Tests: after a password change another session gets 401 and the current one still works
- [x] Tests: deleting an account leaves no rows or files for that user, and another user's data is untouched
- [x] The command works on a stopped and on a running server
