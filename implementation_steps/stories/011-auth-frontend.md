# 011 · Register, log in, log out: frontend

**Needs:** 005, 006, 010 · **Read:** `api.md § Errors` and `§ Auth`; `ui.md § Wording`
**Files:** `frontend/src/lib/api/client.ts`, `frontend/src/lib/session.svelte.ts`, `frontend/src/routes/{login,register,(app)}/`

## Goal

A visitor can sign up, sign in and sign out, and private pages send them to sign in first.

## Build

- `client.ts`: typed `get`, `post`, `put`, `patch`, `del`, and `upload` with progress (XMLHttpRequest, because `fetch`
  gives no upload progress). Failures throw `ApiError { status, code, message, fields }`. No connection gives the code
  `OFFLINE`.
- `session.svelte.ts`: the current user, loaded once through `GET /api/auth/me`.
- `(app)/+layout.ts` guards private routes and goes to `/login?next=…`. Accept `next` only if it starts with a single `/`.
- A 401 on any later call shows a sign-in dialog over the page, so unsaved edits survive. After signing in, repeat the
  failed call once.
- Forms: visible labels, right `autocomplete` values, show-password button, errors next to their field, button disabled
  while sending.
- `(app)/+layout.svelte`: top bar with Designs, PNG creator, account menu and Sign out.

## Done when

- [x] Sign up, sign out, sign in and reload all work in the browser
- [x] Opening `/account` signed out returns there after signing in; `/login?next=//evil.com` goes to the dashboard
- [x] Wrong password shows one clear message and keeps the email
- [x] Unit tests cover error parsing and the `next` check

## Notes

- Dashboard, `/png` and `/account` are placeholder pages for later stories.
- Added `lib/ui/TextField.svelte`, `lib/next.ts` and `lib/form-errors.ts`.
- The sign-in dialog keeps the email fixed, so another account cannot take over the open page.
