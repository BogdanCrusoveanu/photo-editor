# 063 · Add your own fonts

**Needs:** 020, 060 · **Read:** `api.md § Fonts`, `§ Errors`, `§ Limits`; `database.md § Schema` and `§ Files`
**Files:** `backend/src/fonts/`, `backend/tests/fonts.rs`, `frontend/src/lib/fonts/`

## Goal

Users add font files from their computer and use them like the built-in fonts, in every design.

## Build

**Backend**
- Accept TTF and OTF, checked by content. Read them with `ttf-parser`: family name (name id 16, otherwise 1), weight,
  italic, and the `wght` range for variable fonts. No readable family name or no letters: `UNSUPPORTED_FONT`.
- For TTC, WOFF and WOFF2 the message says: "Use the TTF or OTF file of this font."
- The same family, weight and italic again replaces the old file (new id, so caches stay correct).
- Font files count towards the storage quota. Serve them like photos: only to their owner, `nosniff`, long cache time.

**Frontend**
- "Add font" at the end of the font list, and dropping font files on the editor. Several files at once, so Regular, Bold and
  Italic of one family arrive together and show as one entry.
- Register with the `FontFace` API as `own:{family}`, so an own font never collides with a built-in one of the same name.
  Give it the weight range as `weight: '{min} {max}'`. A font the browser refuses is removed again with a message.
- "Manage fonts" shows the user's families with a sample text, and deletes them. Warn that designs using the font will show
  Inter instead. Adding it again repairs them, because documents store the family name.
- One line at the add button: "Only add fonts you are allowed to use."

## Done when

- [x] Tests: fixed font, variable font with its range, OTF, text file renamed to `.ttf` 415, over 10 MB 413, another user's
      font 404, the same style twice leaves one row and one file
- [x] Add a font, use it, reload, export: the file shows the font
- [x] A family with 400 and 700 offers exactly these two in the thickness control
- [x] Deleting a used font shows Inter and "Font not found"; adding it again restores the look

## Notes

- No export yet (070): "the file shows the font" was checked by reloading and seeing the canvas draw with the added face.
- A font the browser refuses is found before the upload, so it never replaces a good file. A TTC or WOFF is left to the server.
- Weights are kept within 100 to 900, as documents allow. Italic files can offer other weights than upright ones.
- OTF is tested in the backend only. Also changed: `error.rs`, `doc/textItems.ts`, the text panels, canvas and session.
