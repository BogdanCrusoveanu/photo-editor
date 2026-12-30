# Editor engine

## State

`lib/editor/store.svelte.ts` exports `class EditorStore`, one per open design, shared through Svelte context.

```ts
doc = $state.raw<DesignDoc>(...);             // raw: documents are immutable, deep proxies would be slow
selection = $state.raw<readonly string[]>([]);
tool = $state<'select' | 'hand' | 'text' | 'shape'>('select');
mode = $state.raw<{ kind: 'normal' } | { kind: 'adjustPhoto'; id: string } | { kind: 'editText'; id: string }>({ kind: 'normal' });
view = $state.raw({ zoom: 1, x: 0, y: 0 });   // not part of undo
live = $state.raw<Live | null>(null);         // only during a drag or pinch: kind, x, y, w, h, rotation, pointer
hovered = $state<string | null>(null);        // the item that the layers panel points at, outlined on the canvas

commit(label, edit: (doc) => doc, opts?: { coalesce?: string }): void
begin(label?): void;  preview(edit): void;  end(label): void;  cancel(): void     // plus isChanging, in between
finish(): void                        // ends a change that is still open, under the label given to `begin`
undo(): void;   redo(): void;         // plus canUndo, canRedo, undoLabel, redoLabel
adjustPhoto(id): void                 // plus adjusting: the id of that photo, or null
change(label, edit): void             // a part of adjusting a photo while that is open, a step of its own otherwise
rewrite(edit): void                   // every state there is, without an undo step
editText(id): void; addAndEditText(id, edit): void   // plus editing: the id of that text, or null
settle: (next, previous) => next      // what every edit goes through, for what follows from the design
reachable: DesignDoc[]                // the design, and all that undo, redo or cancel can bring back
```

## Undo

- `history.ts` is plain TypeScript: a `past` and a `future` list of `{ doc, selection, label }`, 200 entries at most.
- One user action is one entry. A drag, a slider move or a colour pick uses `begin`, many `preview` calls (each edit starts
  from the document at `begin`), then `end`. Escape calls `cancel`.
- `begin`, `commit`, `undo` and `redo` first `finish` a change that is still open. `undo` then takes it back at once.
- `sliding(store, label, edit)` in `lib/editor/sliding.ts` gives a slider its events, as one step.
  `edit` gets the design from before the slide, and reads the old values from there, not from the component.
- An edit that returns the same document adds no entry. A new edit clears `future`.
- `coalesce`: calls with the same key within 600 ms share one entry (arrow-key nudges, typing in a number field).
- Undo restores document and selection. It never changes zoom, tool or saved state on the server.
- Uploads are not undone, only their use in the design.
- When a photo is deleted for good, `rewrite` empties its frames in the design and in all kept documents, and
  `PhotoAdder.forget` keeps it from being added again. A design with a photo that the server does not have cannot be saved.

## Saving

`lib/editor/autosave.svelte.ts` exports `class Autosave`, one per open design, made by `EditorShell`.

- It compares `store.doc` by reference with what the server holds, so every change of the document is saved by itself.
- 1.5 s after the last change, at most 10 s after the first, one save at a time, and never while `store.isChanging`.
- `state` is `saved`, `saving`, `offline` (tries again by itself) or `failed` (refused, needs an edit or the user).
- `conflict` is set when the design was changed or deleted elsewhere. Nothing is saved until the user has chosen.
- A 409 after a lost answer can come from our own earlier save. It is ours only if the server has the very next revision
  with a document that we sent and got no answer for. Anything else is a conflict.
- `saveNow()` resolves to whether the server has everything. Await it before doing something with the saved design. It
  first finishes adjusting a photo, which would otherwise hold up saving for as long as it is open.

## Thumbnails

`lib/editor/thumbnail.ts` exports `class Thumbnails`, one per open design. It draws the saved document with `renderDoc`
and uploads it: after a save once the browser is idle, at most every 30 s. Closing the editor sends at once what is
still missing, and nothing else, as the server takes a picture without a revision: an unchanged tab would replace the
newer picture of another one. For the same reason a conflict drops what was waiting. A failure is only logged.
`lib/dashboard/pictures.ts` counts the uploads of this tab, so that a card that is already on screen loads the new
picture.

## Canvas

Konva stage filling the work area, with four layers:

1. `underlay`: the checkerboard behind a transparent background. Never exported.
2. `content`: one group whose `clipFunc` is the design shape. It holds the background and all items.
3. `outline`: design edge. The grey area around the design is the CSS background of the canvas.
4. `overlay`: selection handles, guides, marquee, and a photo that is adjusted. Never exported.

Zoom and pan are the stage's scale and position: `view.x` and `view.y` are where the design's top left corner is, in CSS
pixels of the canvas. Zoom range 5% to 1600%.

## Rendering items

- Each item is one `Konva.Shape` with `x, y` at the centre, `offsetX = w / 2`, `offsetY = h / 2` and `rotation`.
- Its `sceneFunc` calls `drawItem(ctx, item, images)`, a plain function on a 2D context. Its `hitFunc` traces the shape path.
- `drawItem` has a last parameter `hints`, for words like "Add a photo" in an empty frame. Only the screen sets it.
- The content layer does not listen. What a pointer hits is worked out from the document, in `lib/doc/pick.ts`.
- `syncItems(previousDoc, nextDoc)` compares items by reference and updates only the changed ones, then the order.
- During a drag only the nodes move: by `lib/editor/tools/select.ts`, or by the `Konva.Transformer` for size and rotation.
  The document changes once, at the end. Other panels read live values from `store.live`.
- After a transform, turn scale into size: `w = node.width() * node.scaleX()`, then set the scale back to 1.
- A shadow is cast by the item painted on an offscreen canvas, so it follows transparent PNG edges
  (`render/shadow.ts`). Canvas ignores zoom for shadow blur and offset, so both are multiplied by the current scale.
- Do not use `ctx.filter`: Safari support is not reliable. `render/adjust.ts` changes pixels instead, in a worker.
- `render/adjusted.ts` keeps the results by photo, values and size, at most 256 MB. `drawItem` asks `images.adjusted` for
  the size that its context needs, and draws the original until there is one. While values change it is at most 1024 px.

## Snapping

`lib/doc/snap.ts` is pure: `snapTargets` once at the start of a drag, then `snapMove` or `snapResize` for each step. The
select tool keeps the guides of the last step, which `render/guides.ts` draws on the overlay. `settings.snap` turns it
off for good, and Mod while it is held. Nudges, typed numbers and pinches do not snap.

## Touch and trackpad

- `tools/gestures.ts` says what touches mean. `Recognizer` has no clock and no timer, so tests feed it recorded lists.
  `TouchGestures` connects it to an element, and `wheelGesture` reads the wheel and the trackpad. Safari's own pinch
  events (`gesturestart` and so on) are read in `StageController.listenToTrackpad`.
- `StageController.touched` decides who gets a gesture: the select tool, the view, undo and redo, or the item menu. It
  does so when the gesture starts. What changes on the way, such as the tool, counts for the next one.
- `SelectTool` listens to mouse and pen itself. Touches reach it only as gestures, except on the handles, which are Konva's.
- A double tap on a photo calls `store.adjustPhoto`, if its frame is not empty and the taps left it selected. From then
  on `touched` hands all gestures but the taps of several fingers to `tools/adjustPhoto.ts`.
- `tools/shape.ts` draws with the shape tool, as one open change. A finger reaches it like `SelectTool`.
- `ItemMenu.svelte` is the menu for a right-click and a long press. New item commands get an entry there. It has other
  entries where nothing can be selected (`MenuTarget` is `canvas`), and does not open without any.
- A drag that begins on a locked item shakes the lock in its corner once (`SelectTool.shaking`). On a filled collage cell
  that is locked in place it takes a faded copy to another cell instead, and the two swap photos.

## Adjusting a photo in its frame

- It is one open change, from `store.adjustPhoto(id)` to `end` or `cancel`. Whatever ends the change ends the mode:
  undo, a `commit` from elsewhere, selecting something else, saving. Only `store.change` and `sliding` edit the photo
  without ending it, so controls for a photo use these two.
- `tools/adjustPhoto.ts` has the pointer, the wheel and the fingers. `movePhoto` in `lib/doc/photos.ts` turns two points
  of the design into zoom and pan, always from the document at the start of the gesture.
- `render/adjustView.ts` draws the dimmed design, the photo at 35% and the frame on the overlay. The node of the item is
  hidden meanwhile. The hand tool still moves the view.

## Text

- The height of a text item follows from its lines. `fitTexts(store)` in `tools/text.ts` sets `store.settle`, so every
  `commit` and `preview` fits the items that it changed, under the same top edge. No edit has to do it itself.
- While a font is on its way, the item keeps its height and is not drawn. It is fitted with `rewrite` when the font arrives.
- `lib/doc/textLayout.ts` breaks lines as a textarea does. `render/drawText.ts` draws them.
- Typing is one open change, like adjusting a photo. `TextEditor.svelte` lays a textarea with see-through letters on the
  item, so the canvas goes on showing the text. `store.end` removes a text that was left empty.
- Fonts are in `lib/fonts/`: `catalog.ts` is plain data, `registry.ts` loads them. Whatever draws a whole design awaits
  `loadFontsOf(doc.items)` first.
- The user's fonts are in `own.svelte.ts`, which hands them to the catalog. Until their list is here, a text with one is
  not drawn. `ownFonts.onchange` tells the canvas to redraw, and `fitTexts` to fit the texts of an added family.

## Images

`ImageCache.get(assetId)` returns a loaded `HTMLImageElement` or `null`, starts loading if needed, and asks for a redraw
when ready. While loading, draw a light grey frame. If loading fails, draw the frame with a broken-image icon and "Retry".
Browsers apply EXIF orientation when drawing, which matches the width and height the server stores.

`imageOf` is asked first, for photos that need no loading: those that were added from a file, for as long as the design or
undo can show them. `sizeOf(assetId)` is the size of a loaded photo; commands get it as `shell.photoSize`.

## Adding photos

`lib/editor/addPhotos.svelte.ts` exports `class PhotoAdder`, one per open design, made by `EditorShell`.

- `addFiles(files, target?)` uploads, then adds everything that arrived as one undo step. `addAsset` is for a photo that
  the server has. `targetAt(point)` says where a drop goes; without a point it is the middle of the view.
- Until then only `shown.doc` has the photos, with ids like `local:3`. The canvas draws that one. `store.doc`, the tools and
  autosave never see it.
- What arrives in the middle of a drag or another open change waits for its end.
- `busy` is true while photos are on their way. Leaving the editor asks first.
- The first photo of an empty design fills it. If that one does not arrive, the next one on its way takes its place.
- Files can be dropped anywhere in the editor, a photo from the panel only on the canvas.

## Export

`renderDoc(doc, scale)` in `render/renderDoc.ts` builds a detached Konva group with the nodes of the screen, so with the
same `drawItem`, waits for all photos and fonts, and returns a canvas of `outputSize(doc, scale)` pixels. A photo that
cannot be loaded or adjusted fails it. Screen, export and thumbnails share this path, so never draw an item anywhere else.
The caller empties the canvas when done (`width = height = 0`).

An export uses adjusted photos in full: `renderDoc` awaits `AdjustedImages.full` for each one before drawing.

`lib/editor/export/` makes the file: `exportImage` (PNG with `pHYs`, JPEG on white, WebP), `download`, `copyImage`.
What needs real pixels is tested in a browser, in `frontend/tests/e2e/` (`npm run e2e`).

## Adding a feature

1. Pure edit in `lib/doc/ops.ts` with tests. 2. Command in `lib/editor/commands.ts` (label, `isEnabled`, `run`).
3. Buttons, menus and shortcuts all call the command, never the edit directly.
4. Its keys go into the table in `lib/editor/shortcuts.ts`. The help dialog follows by itself; tooltips and menus show
   `keysOf(id)`.

`run(store, shell)` gets what lies outside the store from `shell`: zoom, fit, save, help, choosing photos, the size
of a photo, the middle of the view, messages. `EditorShell` makes it.
