# BUG-002 · On Windows all frontend tests fail from a lowercase drive letter

**Severity:** low (only the check, the app works)
**Found in:** 050 · **Files:** `scripts/check.mjs`

## Steps to reproduce

1. On Windows, go to the project with a lowercase drive letter, as some editors open it: `cd /d d:\Projects\photo-editor`.
2. Run `node scripts/check.mjs fe`.

## Expected / actual

- Expected: the same result as from `D:\`.
- Actual: `Test Files 40 failed (40)`, `Tests no tests`, with `Cannot read properties of undefined (reading 'config')` or
  `Vitest failed to find the current suite`. 5 of 5 runs from `d:\`, 0 of 5 from `D:\`. Probably vitest is loaded twice,
  under two spellings of its path.
- Until then: `node D:/Projects/photo-editor/scripts/check.mjs`.

## Done when

- [ ] The steps above pass from both spellings
