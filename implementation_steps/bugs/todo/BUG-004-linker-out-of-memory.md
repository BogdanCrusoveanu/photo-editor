# BUG-004 · The backend tests sometimes fail to build: the linker runs out of memory

**Severity:** low (only the check, the app works)
**Found in:** 082 · **Files:** `scripts/check.mjs`, `backend/Cargo.toml`

## Steps to reproduce

1. On Windows, after a change that relinks the test programs, run `node scripts/check.mjs`.

## Expected / actual

- Expected: the tests are built and run.
- Actual: `error: linking with link.exe failed: exit code: 1102`, in another run `rustc` ended with
  `STATUS_STACK_BUFFER_OVERRUN`. Seen in 2 of 2 runs. Probably many test programs, each with `ort`, are linked at once.
- Until then: `cargo test -j 2` in `backend/`, which passed.

## Done when

- [ ] A test fails without the fix and passes with it
- [ ] The steps above give the expected result
