# Implementation steps

This is the only file every agent reads. It holds the workflow and the status of every task.

## Workflow

1. Pick your task: the one you were given, or the first `todo` below whose dependencies are all `done`.
2. Set its status to `doing` in the table.
3. Read the story file, then only what its **Read** line names. `api.md § Assets` means that one section:
   find the heading and read to the next one.
4. Build it. Stay inside the files on the story's **Files** line unless the task cannot work without more.
5. Tick every **Done when** box, each one checked by a test or by using the app. Then run `node scripts/check.mjs`
   (exists after 005; before that, run the commands in `stack.md § Commands`).
6. Set the status to `done`. Do not commit: give the user one commit message for code, story file and this table
   together, such as `043: select, move, resize and rotate`. The user checks the work and commits it.

Rules:

- The reference files are the contract between stories. If one is wrong or incomplete, fix it in the same commit.
- If you had to deviate from a story, add a `## Notes` section to it, five lines at most.
- Do not add a dependency that is not in `stack.md`. If you need one, add it there with a one-line reason.
- If you find a bug outside your task, create `bugs/BUG-NNN-short-name.md` from `templates/bug.md`, add a row under
  Bugs, and carry on with your own task.
- If you are stuck, set `blocked` and write the reason in the story's Notes.

Status: `todo` · `doing` · `blocked` · `done`. Size: S = small, M = medium, L = large (one agent session at most).

## References (open only when a story names them)

| File | Holds |
|---|---|
| `reference/architecture.md` | Folder layout, module boundaries, configuration, decisions |
| `reference/stack.md` | Exact versions, known traps, commands |
| `reference/database.md` | Tables and file storage |
| `reference/api.md` | Endpoints, errors, limits |
| `reference/document-model.md` | The design document: types, geometry, lock rules |
| `reference/editor-engine.md` | Editor state, undo, canvas rendering |
| `reference/ui.md` | Layout, colours, components, wording |
| `reference/shortcuts.md` | Keyboard shortcuts and gestures |

## Stories

### Phase 0: Foundation

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [001](stories/001-toolchain.md) | Install the toolchain (needs a person) | none | S | done |
| [002](stories/002-backend-skeleton.md) | Backend skeleton | 001 | M | done |
| [003](stories/003-frontend-skeleton.md) | Frontend skeleton | none | M | done |
| [004](stories/004-database.md) | Database and migrations | 002 | M | done |
| [005](stories/005-scripts-and-ci.md) | Dev and check scripts, CI | 003, 004 | M | done |
| [006](stories/006-ui-components.md) | Design tokens and base components | 003 | M | done |

### Phase 1: Accounts

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [010](stories/010-auth-backend.md) | Register, log in, log out: backend | 004 | M | done |
| [011](stories/011-auth-frontend.md) | Register, log in, log out: frontend | 005, 006, 010 | M | done |
| [012](stories/012-account-settings.md) | Account settings and password reset command | 011 | M | todo |

### Phase 2: Photos

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [020](stories/020-asset-upload.md) | Upload, store and serve photos | 010 | L | todo |
| [021](stories/021-asset-library-api.md) | List, search, rename and delete photos | 020, 030 | S | todo |
| [022](stories/022-image-intake.md) | Paste, drop and pick photos | 011, 020 | M | todo |

### Phase 3: Designs

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [030](stories/030-designs-api.md) | Designs API | 020 | M | todo |
| [031](stories/031-document-model.md) | Document model and geometry | 003 | M | todo |
| [032](stories/032-dashboard.md) | Dashboard | 011, 030, 031 | M | todo |
| [033](stories/033-new-design.md) | New design: shape and dimensions | 032 | M | todo |

### Phase 4: Editor core

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [040](stories/040-editor-store-undo.md) | Editor state, undo and redo | 031 | M | todo |
| [041](stories/041-canvas-rendering.md) | Canvas, zoom and design shape | 040 | L | todo |
| [042](stories/042-editor-shell.md) | Editor screen | 033, 041 | M | todo |
| [043](stories/043-select-transform.md) | Select, move, resize, rotate | 042 | L | todo |
| [044](stories/044-autosave.md) | Autosave | 042 | M | todo |
| [045](stories/045-keyboard-shortcuts.md) | Keyboard shortcuts | 043 | M | todo |
| [046](stories/046-gestures.md) | Touch and trackpad gestures | 043 | M | todo |

### Phase 5: Composing

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [050](stories/050-add-photos.md) | Add photos to a design | 021, 022, 043 | M | todo |
| [051](stories/051-fit-photo-in-shape.md) | Fit a photo inside any shape | 050 | L | todo |
| [052](stories/052-layers-panel.md) | Layers panel | 043 | M | todo |
| [053](stories/053-locking.md) | Lock items in place | 052 | S | todo |
| [054](stories/054-properties-panel.md) | Exact dimensions and properties | 043 | M | todo |
| [055](stories/055-resize-design.md) | Change the design's size and shape | 054 | M | todo |
| [056](stories/056-snapping-align.md) | Snapping, alignment, distribution | 043 | L | todo |
| [057](stories/057-clipboard-duplicate.md) | Copy, cut, paste, duplicate | 045, 050 | M | todo |
| [058](stories/058-shape-items.md) | Shape items | 054 | M | todo |
| [059](stories/059-collage-layouts.md) | Collage layouts | 051, 053 | L | todo |
| [060](stories/060-text-items.md) | Text: font, colour, size, thickness | 054 | L | todo |
| [061](stories/061-photo-styling.md) | Photo adjustments, borders, shadows | 051, 054 | L | todo |
| [062](stories/062-grouping.md) | Group items | 052, 057 | M | todo |
| [063](stories/063-own-fonts.md) | Add your own fonts | 020, 060 | M | todo |

### Phase 6: Export

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [070](stories/070-export.md) | Export as PNG, JPEG or WebP | 050 | M | todo |
| [071](stories/071-design-thumbnails.md) | Design thumbnails | 044, 070 | S | todo |

### Phase 7: PNG creator

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [080](stories/080-png-creator.md) | PNG creator: paste, crop, size, download | 022, 031 | L | todo |
| [081](stories/081-background-removal-api.md) | Background removal: backend | 020 | L | todo |
| [082](stories/082-auto-cutout.md) | Background removal: PNG creator | 080, 081 | M | todo |
| [083](stories/083-erase-restore-brush.md) | Erase and restore brush | 080 | M | todo |
| [084](stories/084-magic-wand.md) | Remove a colour with one click | 083 | M | todo |
| [085](stories/085-cutout-in-editor.md) | Remove a background in the editor | 051, 082, 086 | M | todo |
| [086](stories/086-my-pngs.md) | My PNGs: save, name, search, reuse | 021, 050, 080 | L | todo |
| [087](stories/087-suggest-cutout.md) | Detect the subject and suggest the shape | 082, 084 | L | todo |

### Phase 8: Release

| ID | Story | Needs | Size | Status |
|---|---|---|---|---|
| [090](stories/090-e2e-tests.md) | End-to-end tests | 057, 059, 063, 070, 085, 087 | M | todo |
| [091](stories/091-accessibility-responsive.md) | Accessibility and small screens | 090 | M | todo |
| [092](stories/092-performance.md) | Performance | 061, 070 | M | todo |
| [093](stories/093-security.md) | Security hardening | 012, 081 | M | todo |
| [094](stories/094-packaging.md) | Packaging, backup, user README | 090, 093 | M | todo |

First usable version: phases 0 to 4, then 050 to 054, 060, 070 and phase 7.
Ideas that are not planned yet live in `backlog.md`.

### Bugs

| ID | Bug | Severity | Status |
|---|---|---|---|
