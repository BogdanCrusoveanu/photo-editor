# BUG-001 · An autosave test fails now and then

**Severity:** low (only the test, saving works)
**Found in:** 044, seen while checking 045 · **Files:** `frontend/src/lib/editor/autosave.test.ts`

## Steps to reproduce

1. In `setUp`, let `preview` move by 0.001 on its 18th call and by 0.5 on all others, instead of by `Math.random()`.
2. Run the test "does not save between begin and end".

## Expected / actual

- Expected: it passes every time.
- Actual: `expected [] to deeply equal [ { revision: 1, doc: { …(9) } } ]`. A random move under 0.005 rounds to 0, so the
  document is the saved one again and the 10 s limit starts over. The save then comes 1.5 s after `end`, not at once. With
  `Math.random()` this happens in about 2 of 100 runs.

- The test "waits for the end of an open change" fails for the same reason, with `expected true to be false`: seen in 050.

## Done when

- [ ] `preview` uses fixed moves that always change the document
- [ ] The test passes 200 times in a row
