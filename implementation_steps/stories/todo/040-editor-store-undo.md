# 040 · Editor state, undo and redo

**Needs:** 031 · **Read:** `editor-engine.md § State` and `§ Undo`
**Files:** `frontend/src/lib/editor/{store.svelte.ts,history.ts,commands.ts}`

## Goal

One place holds the open design, and every change to it can be undone and redone.

## Build

- `history.ts` in plain TypeScript: `push`, `undo`, `redo`, `clear`, the 200-entry limit, coalescing with a clock passed in.
- `EditorStore` as described in the reference. Calling `begin` twice ends the first change properly instead of losing it.
- Remove ids from `selection` when their item disappears.
- `commands.ts`: `Command { id, label, shortcut?, isEnabled(store), run(store) }` and a registry. First commands: undo,
  redo, delete, select all, select none, forward, backward, to front, to back.

## Done when

- [ ] Tests: 3 edits, 3 undos, 3 redos give the exact same document objects (`===`)
- [ ] Tests: 100 previews between `begin` and `end` make one entry; `cancel` makes none and restores the document
- [ ] Tests: an edit after undo clears redo; entry 201 drops the oldest; coalescing works inside 600 ms and not after
- [ ] A property test runs 500 random edits, undoes all of them and gets the first document back
