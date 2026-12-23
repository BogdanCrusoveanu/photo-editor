// What the user can do in the editor. Buttons, menus and shortcuts all run these, never an edit directly.
// The keys for them are in `shortcuts.ts`.

import { fillDesign } from '#lib/doc/photos.ts';
import {
  canDelete,
  canEdit,
  canSelectOnCanvas,
  canTransform,
  duplicateItems,
  moveItems,
  removeItems,
  reorderItems
} from '#lib/doc/ops.ts';
import type { DesignDoc, PhotoItem } from '#lib/doc/types.ts';
import type { EditorStore, Tool } from './store.svelte.ts';

/** What a command can ask of the editor around the store. */
export interface Shell {
  /** The middle of the canvas stays in place. */
  zoomTo(zoom: number): void;
  fit(): void;
  save(): void;
  showShortcuts(): void;
  /** Lets the user choose files. */
  addPhotos(): void;
  replacePhoto(id: string): void;
}

export interface Command {
  id: string;
  label: string;
  isEnabled(store: EditorStore): boolean;
  run(store: EditorStore, shell: Shell): void;
}

/** How far a duplicate lands from its original, in design pixels. */
const DUPLICATE_OFFSET = 16;
const ZOOM_STEP = 1.25;

/** What "select all" takes: not what is hidden, and not what only the layers panel can select. */
const selectable = (store: EditorStore) =>
  store.doc.items.filter((item) => item.visible && canSelectOnCanvas(item));

/** The selected item, if it is one photo. An empty frame is none. */
export function selectedPhoto({ doc, selection }: EditorStore): PhotoItem | null {
  if (selection.length !== 1) return null;
  const item = doc.items.find((item) => item.id === selection[0]);
  return item?.kind === 'photo' && item.content ? item : null;
}

function reorder(id: string, label: string, to: 'front' | 'back' | 'forward' | 'backward') {
  const edit = (doc: DesignDoc, store: EditorStore) => reorderItems(doc, store.selection, to);
  return {
    id,
    label,
    isEnabled: (store) => edit(store.doc, store) !== store.doc,
    run: (store) => store.commit(label, (doc) => edit(doc, store))
  } satisfies Command;
}

/** Quick presses are one undo step, whatever their direction. */
function nudge(id: string, dx: number, dy: number) {
  return {
    id,
    label: `Move by ${Math.abs(dx + dy)} px`,
    isEnabled: (store) =>
      store.doc.items.some((item) => store.selection.includes(item.id) && canTransform(item)),
    run: (store) =>
      store.commit('Move', (doc) => moveItems(doc, store.selection, dx, dy), { coalesce: 'nudge' })
  } satisfies Command;
}

function chooseTool(id: string, label: string, tool: Tool) {
  return {
    id,
    label,
    // A drag goes on with the tool that it was begun with.
    isEnabled: (store) => store.live === null,
    run: (store) => {
      store.tool = tool;
    }
  } satisfies Command;
}

/** The design with the selected photo as large as it is, or the same one if there is nothing to do. */
function filled(store: EditorStore) {
  const photo = selectedPhoto(store);
  return photo ? fillDesign(store.doc, photo.id) : store.doc;
}

export const commands = {
  undo: {
    id: 'undo',
    label: 'Undo',
    isEnabled: (store) => store.canUndo,
    run: (store) => store.undo()
  },
  redo: {
    id: 'redo',
    label: 'Redo',
    isEnabled: (store) => store.canRedo,
    run: (store) => store.redo()
  },
  duplicate: {
    id: 'duplicate',
    label: 'Duplicate',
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
    isEnabled: (store) =>
      store.doc.items.some((item) => store.selection.includes(item.id) && canDelete(item)),
    run: (store) => store.commit('Delete', (doc) => removeItems(doc, store.selection))
  },
  selectAll: {
    id: 'selectAll',
    label: 'Select all',
    isEnabled: (store) => selectable(store).length > 0,
    run: (store) => {
      store.selection = selectable(store).map((item) => item.id);
    }
  },
  selectNone: {
    id: 'selectNone',
    label: 'Select nothing',
    isEnabled: (store) => store.selection.length > 0,
    run: (store) => {
      store.selection = [];
    }
  },
  addPhotos: {
    id: 'addPhotos',
    label: 'Add photos',
    isEnabled: (store) => store.live === null,
    run: (_, shell) => shell.addPhotos()
  },
  replacePhoto: {
    id: 'replacePhoto',
    label: 'Replace photo',
    isEnabled: (store) => {
      const photo = selectedPhoto(store);
      return photo !== null && canEdit(photo);
    },
    run: (store, shell) => {
      const photo = selectedPhoto(store);
      if (photo) shell.replacePhoto(photo.id);
    }
  },
  fillDesign: {
    id: 'fillDesign',
    label: 'Fill the design with the photo',
    isEnabled: (store) => filled(store) !== store.doc,
    run: (store) => store.commit('Fill the design', () => filled(store))
  },
  nudgeLeft: nudge('nudgeLeft', -1, 0),
  nudgeRight: nudge('nudgeRight', 1, 0),
  nudgeUp: nudge('nudgeUp', 0, -1),
  nudgeDown: nudge('nudgeDown', 0, 1),
  nudgeLeftFar: nudge('nudgeLeftFar', -10, 0),
  nudgeRightFar: nudge('nudgeRightFar', 10, 0),
  nudgeUpFar: nudge('nudgeUpFar', 0, -10),
  nudgeDownFar: nudge('nudgeDownFar', 0, 10),
  forward: reorder('forward', 'Bring forward', 'forward'),
  backward: reorder('backward', 'Send backward', 'backward'),
  toFront: reorder('toFront', 'Bring to front', 'front'),
  toBack: reorder('toBack', 'Send to back', 'back'),
  selectTool: chooseTool('selectTool', 'Select tool', 'select'),
  handTool: chooseTool('handTool', 'Hand tool', 'hand'),
  // Zooming is always on, also at the limits: the browser would zoom the page instead.
  zoomIn: {
    id: 'zoomIn',
    label: 'Zoom in',
    isEnabled: () => true,
    run: (store, shell) => shell.zoomTo(store.view.zoom * ZOOM_STEP)
  },
  zoomOut: {
    id: 'zoomOut',
    label: 'Zoom out',
    isEnabled: () => true,
    run: (store, shell) => shell.zoomTo(store.view.zoom / ZOOM_STEP)
  },
  zoomFull: {
    id: 'zoomFull',
    label: 'Zoom to 100%',
    isEnabled: () => true,
    run: (_, shell) => shell.zoomTo(1)
  },
  zoomFit: {
    id: 'zoomFit',
    label: 'Fit the design on screen',
    isEnabled: () => true,
    run: (_, shell) => shell.fit()
  },
  save: {
    id: 'save',
    label: 'Save now',
    isEnabled: () => true,
    run: (_, shell) => shell.save()
  },
  showShortcuts: {
    id: 'showShortcuts',
    label: 'Keyboard shortcuts',
    isEnabled: () => true,
    run: (_, shell) => shell.showShortcuts()
  }
} satisfies Record<string, Command>;

export type CommandId = keyof typeof commands;
