# 022 · Paste, drop and pick photos

**Needs:** 011, 020 · **Read:** `api.md § Assets` and `§ Limits`; `ui.md § Wording`
**Files:** `frontend/src/lib/intake/`

## Goal

One shared way for photos to enter the app by paste, drag and drop, or file picker. The editor and the PNG creator use it.

## Build

- `readClipboard(event)`: image files from `clipboardData`. If there is only an HTML `<img>`, use it when its `src` is a
  data URL. For a web address, say: "This site does not share the photo itself. Save it and add the file."
- `dropTarget` attachment: highlights the area, accepts several files, ignores drags that carry no files.
- `pickFiles()`: file input for JPEG, PNG, WebP, several at once.
- A "Paste" button using `navigator.clipboard.read()`, hidden where the browser lacks it. Touch users have no Mod+V.
- `uploadPhotos(files)`: check type and size before sending, run 3 uploads at a time, report progress per file, allow
  cancel and retry. One bad file does not stop the others.
- Pasted pictures have no useful name: call them `Pasted photo 2026-12-22 10.15`.

## Done when

- [ ] By hand in Chrome and Firefox: paste a screenshot, paste "Copy image" from a web page, drop three files, pick a file
- [ ] A 30 MB file and a PDF are each refused with a message that says why, without a request being sent
- [ ] Unit tests cover the file checks and the three-at-a-time queue
