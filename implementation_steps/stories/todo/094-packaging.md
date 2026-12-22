# 094 · Packaging, backup, user README

**Needs:** 090, 093 · **Read:** `architecture.md § Configuration`; `database.md § Files`
**Files:** `Dockerfile`, `compose.yaml`, `.dockerignore`, `.env.example`, `scripts/backup.mjs`, `README.md`

## Goal

Anyone can run their own copy with one command and restore it after a crash.

## Build

- Dockerfile in stages: frontend, backend, then a small Debian image with a normal user, `/data` volume and health check.
  Debian rather than Alpine, because the AI runtime needs glibc.
- The model is not in the image. `compose.yaml` keeps it in the volume, and the README says how to fetch it.
- Backup while running: `VACUUM INTO` for the database first, then copy `assets/`, `thumbs/` and `fonts/`. A photo may then exist
  without a row, never the other way round. Describe restoring step by step.
- README: what it is, one screenshot, start with Docker, start for development, settings, backup, HTTPS behind a proxy that
  must pass `Host` and `Origin` unchanged, licences of fonts and AI model.

## Done when

- [ ] On a machine with only Docker, following the README leads to a working app with background removal
- [ ] Backup, delete the volume, restore: account, designs and photos are back
- [ ] The container runs as a normal user and stops within 10 s
