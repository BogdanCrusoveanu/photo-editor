# 058 · Shape items

**Needs:** 054 · **Read:** `document-model.md § Types` and `§ Shape path`
**Files:** `frontend/src/lib/editor/panels/{ShapesPanel,FillSection,StrokeSection}.svelte`, `frontend/src/lib/editor/tools/shape.ts`

## Goal

Users can add coloured shapes as backgrounds, badges and decoration.

## Build

- Shapes panel with all shape kinds. Click adds one at the centre; choosing one and dragging on the canvas draws it at that
  size (Shift keeps it regular).
- Fill: none, colour, two-colour gradient with angle. Stroke: width and colour, drawn inside.
- Shape settings as in story 051 (corner radius, sides, points, inner size). Move that control to a shared component.
- "Use as photo frame" turns a shape into an empty photo frame with the same place, shape and stroke.

## Done when

- [ ] Every shape can be added, drawn, recoloured and exported identically
- [ ] A gradient looks the same at every zoom and in a rotated item turns with it
- [ ] Drawing with a tiny drag (under 4 px) adds the default size instead
