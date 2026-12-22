# 087 · Detect the subject and suggest the shape

**Needs:** 082, 084 · **Read:** `document-model.md § Shape path`; `ui.md § Principles` and `§ Wording`
**Files:** `frontend/src/lib/cutout/{suggest.ts,suggest.worker.ts,Suggestions.svelte}`

## Goal

After pasting an image, the PNG creator shows by itself what it would cut out. The user accepts with one click, picks
another suggestion, or ignores it.

## Build

**Finding the mask**, as soon as an image is loaded, in this order:
1. More than 1% of the image is already transparent: use its own transparency. No request.
2. All four corners have nearly the same colour: fill from the corners (story 084). This is instant and exact for logos.
3. If `cutoutAvailable`: `getMask` from story 082. When 2 already gave a suggestion, add this one as a further choice, and
   never swap out what the user is looking at.

**Suggestions from a mask**: `suggest(mask, w, h)`, pure, on a copy of at most 512 px, in a worker:
- Split at 128 into connected areas. Drop areas under 1% of the image and keep the 5 largest.
- No suggestion if the areas cover under 1% or over 95% of the image, or if more than 30% of the subject's pixels are
  undecided (64 to 192).
- One area: "Subject". Several: "Everything" first, then each one alone, largest first.
- **Clean shapes**: fill holes, then compare the area with every shape kind placed on its bounding box
  (`pointInShape`, overlap = common area / total area). Offer the best one from 0.96. If two are within 0.005, take the simpler
  one. Circle only if the sides differ by less than 4%. So a photo of a coin offers "Circle" with a perfect edge as well.
  Compare with: rectangle, rounded rectangle (radius 0.2, 0.4, 0.6, 0.8), ellipse, polygons with 3, 5, 6 and 8 sides, star with 5
  points, heart. In a trial with slightly rough edges the right shape reached at least 0.98, a person, a bottle and a blob at
  most 0.81.

**Showing them**
- A dashed outline around the subject, the rest slightly dimmed, and a bar: "Found a subject" with small previews, **Use this**
  and **Ignore**. Enter accepts, Escape ignores. Pointing at a preview shows it on the image.
- Nothing changes before "Use this". An outline then sets `mask`; a clean shape sets `crop` and `shape`. One undo step.
- While searching: a small "Looking for the subject…". All tools work meanwhile, and using one closes the bar. The
  "Suggestions" button opens it again.
- Nothing found: "No clear subject found. Choose a shape or use the brush." No dialog, no error look.
- Switch "Suggest automatically", on at first, remembered. Under the paste area: "A small copy is sent to this server to find
  the subject. It is not stored." With the switch off, nothing is sent until the user asks.
- A new image cancels the search for the old one.

## Done when

- [ ] Tests with drawn masks: circle, ellipse, rectangle, rounded rectangle, star, two areas, specks, empty, full, undecided
- [ ] A drawn blob that is no clean shape gives an outline only
- [ ] By hand: portrait, coin, logo on white, two people, landscape without a subject; write the results into Notes
- [ ] With the switch off no request is sent; without the AI model a logo on white still gets a suggestion
- [ ] Ignoring leaves image and undo history untouched
