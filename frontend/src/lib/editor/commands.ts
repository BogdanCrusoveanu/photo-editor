// What the user can do in the editor. Buttons, menus and shortcuts all run these, never an edit directly.

import {
  canDelete,
  canSelectOnCanvas,
  duplicateItems,
  removeItems,
  reorderItems
} from '#lib/doc/ops.ts';
import type { DesignDoc } from '#lib/doc/types.ts';
import type { EditorStore } from './store.svelte.ts';

export interface Command {
  id: string;
  label: string;
  /** Each one works, written as in `shortcuts.md`. */
  shortcut?: readonly string[];
  isEnabled(store: EditorStore): boolean;
  run(store: EditorStore): void;
}

/** How far a duplicate lands from its original, in design pixels. */
const DUPLICATE_OFFSET = 16;

/** What "select all" takes: not what is hidden, and not what only the layers panel can select. */
const selectable = (store: EditorStore) =>
  store.doc.items.filter((item) => item.visible && canSelectOnCanvas(item));

function reorder(
  id: string,
  label: string,
  shortcut: string,
  to: 'front' | 'back' | 'forward' | 'backward'
): Command {
  const edit = (doc: DesignDoc, store: EditorStore) => reorderItems(doc, store.selection, to);
  return {
    id,
    label,
    shortcut: [shortcut],
    isEnabled: (store) => edit(store.doc, store) !== store.doc,
    run: (store) => store.commit(label, (doc) => edit(doc, store))
  };
}

export const commands = {
  undo: {
    id: 'undo',
    label: 'Undo',
    shortcut: ['Mod+Z'],
    isEnabled: (store) => store.canUndo,
    run: (store) => store.undo()
  },
  redo: {
    id: 'redo',
    label: 'Redo',
    shortcut: ['Mod+Shift+Z', 'Mod+Y'],
    isEnabled: (store) => store.canRedo,
    run: (store) => store.redo()
  },
  duplicate: {
    id: 'duplicate',
    label: 'Duplicate',
    shortcut: ['Mod+D'],
    isEnabled: (store) => store.selection.length > 0,
    run: (store) => {
      let copies: string[] = [];
      store.commit('Duplicate', (doc) => {
        const result = duplicateItems(doc, store.selection, (item) => ({
          x: item.x + DUPLICATE_OFFSET,
          y: item.y + DUPLICATE_OFFSET
        }));
        copies = result.ids;
        return result.doc;
      });
      if (copies.length > 0) store.selection = copies;
    }
  },
  delete: {
    id: 'delete',
    label: 'Delete',
    shortcut: ['Delete', 'Backspace'],
    isEnabled: (store) =>
      store.doc.items.some((item) => store.selection.includes(item.id) && canDelete(item)),
    run: (store) => store.commit('Delete', (doc) => removeItems(doc, store.selection))
  },
  selectAll: {
    id: 'selectAll',
    label: 'Select all',
    shortcut: ['Mod+A'],
    isEnabled: (store) => selectable(store).length > 0,
    run: (store) => {
      store.selection = selectable(store).map((item) => item.id);
    }
  },
  selectNone: {
    id: 'selectNone',
    label: 'Select nothing',
    shortcut: ['Escape'],
    isEnabled: (store) => store.selection.length > 0,
    run: (store) => {
      store.selection = [];
    }
  },
  forward: reorder('forward', 'Bring forward', 'Mod+]', 'forward'),
  backward: reorder('backward', 'Send backward', 'Mod+[', 'backward'),
  toFront: reorder('toFront', 'Bring to front', 'Mod+Shift+]', 'front'),
  toBack: reorder('toBack', 'Send to back', 'Mod+Shift+[', 'back')
} satisfies Record<string, Command>;
