# BUG-003 · A "Mixed" number field ignores the value of the first item

**Severity:** medium
**Found in:** 054, seen in the review of 058 · **Files:** `frontend/src/lib/ui/NumberField.svelte`

## Steps to reproduce

1. Select two shapes with stroke widths 5 and 10. "Stroke width" says "Mixed".
2. Type 5 and press Enter.

## Expected / actual

- Expected: both strokes are 5 px wide.
- Actual: nothing changes, because the typed number is the one that the field holds. `Slider` passes `mixed` to
  `gesture.preview`, and `NumberField` does not.

## Done when

- [x] A test fails without the fix and passes with it
- [x] The steps above give the expected result
