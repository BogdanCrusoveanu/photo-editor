# 057 · Copy, cut, paste, duplicate

**Needs:** 045, 050 · **Read:** `shortcuts.md § Keyboard` · **Files:** `frontend/src/lib/editor/clipboard.ts`

## Goal

Items can be copied within a design and to another design, and paste does the right thing for photos from outside.

## Build

- Use the browser's `copy`, `cut` and `paste` events, not `keydown`. On copy, call `preventDefault` and write the items as
  JSON with `clipboardData.setData('application/x-photo-editor+json', …)`. The system clipboard then always holds only the
  newest thing, so a later screenshot replaces our items by itself. Never put the JSON in plain text.
- Copy buttons in menus trigger the same event with `document.execCommand('copy')`.
- On paste decide in this order: our items, image files (story 022), plain text (a text item once story 060 exists).
- Pasted items get new ids and new group ids, sit 24 px away from the original (repeated pastes keep stepping), and are
  selected. In another design they go to the centre.
- Check pasted JSON with the item schema. Drop photos that no longer exist, with a message.
- Duplicate (Mod+D) does the same without the clipboard and repeats the last offset.
- Cut skips locked items. Copies of locked items are unlocked.

## Done when

- [ ] Copy in one tab and paste in another design works in Chrome, Firefox and, if available, Safari
- [ ] Copy an item, then take a screenshot, then paste: the screenshot is pasted
- [ ] Mod+C with text selected in a field copies the text, not the item
- [ ] Each paste is one undo entry
