# 031 · Document model and geometry

**Needs:** 003 · **Read:** `document-model.md` · **Files:** `frontend/src/lib/doc/`

## Goal

The complete, tested description of a design in plain TypeScript. Everything in the editor builds on it.

## Build

- `types.ts` as in the reference. `schema.ts` with zod and `parseDoc`. The zod type and the TypeScript type must match;
  prove it with a type-level test.
- `create.ts`: `createDoc(options)`, `createPhoto`, `createShape`, `createText` with sensible defaults.
- `shapes.ts`: `tracePath`, `pointInShape`, `shapeBounds`. `tracePath` takes a small interface (`moveTo`, `lineTo`,
  `bezierCurveTo`, `ellipse`, `arcTo`, `closePath`), so tests can record the calls.
- `geometry.ts`: `placeImage`, rotated bounding box, corner points, rotating a point, uniting boxes, normalising angles,
  px ↔ cm, mm, inch through `dpi`.
- `ops.ts`, first set: add, remove, update, move, resize, reorder, set lock, set visible, rename. All follow the lock rules.

## Done when

- [ ] The placement table in the reference passes as tests
- [ ] For every shape kind, the traced path touches all four sides of a 300 × 200 box
- [ ] Every row of the lock table has a test
- [ ] Every edit keeps untouched items identical (`===`) and returns the same document when nothing changes
- [ ] `parseDoc` rejects a wrong type, a negative size, an unknown kind and version 2, each naming the field
