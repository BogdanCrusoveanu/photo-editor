// What the user can do in the editor. Buttons, menus and shortcuts all run these, never an edit directly.
// The keys for them are in `shortcuts.ts`.

import { alignItems, distributeItems, type Alignment } from '#lib/doc/align.ts';
import type { PhotoSize, Point } from '#lib/doc/geometry.ts';
import { enteredGroup, group, groupsOf, ungroupItems, withGroups } from '#lib/doc/groups.ts';
import {
  addFrame,
  fillDesign,
  matchRatio,
  movePhoto,
  resetPosition,
  setFit
} from '#lib/doc/photos.ts';
import { applyLook, lookOf, photosOf } from '#lib/doc/look.ts';
import {
  areLocked,
  canDelete,
  canEdit,
  canSelectOnCanvas,
  canTransform,
  itemsOf,
  moveItems,
  removeItems,
  reorderItems,
  setLock,
  toggleLock
} from '#lib/doc/ops.ts';
import { useAsFrame } from '#lib/doc/shapeItems.ts';
import { textsOf, toggleBold, toggleItalic } from '#lib/doc/textItems.ts';
import type { DesignDoc, Lock, PhotoItem, TextItem } from '#lib/doc/types.ts';
import type { MenuChoices } from '#lib/ui/MenuItems.svelte';
import { duplicateSelection } from './clipboard.ts';
import type { PhotoCutouts } from './cutout.svelte.ts';
import { copiedLook } from './look.svelte.ts';
import type { EditorStore, Tool } from './store.svelte.ts';
import { addText } from './tools/text.ts';

/** What a command can ask of the editor around the store. */
export interface Shell {
  /** The middle of the canvas stays in place. */
  zoomTo(zoom: number): void;
  fit(): void;
  save(): void;
  /** Opens the export dialog. */
  export(): void;
  showShortcuts(): void;
  /** Has the browser copy or cut the selected items. */
  clipboard(action: 'copy' | 'cut'): void;
  /** Lets the user choose files. */
  addPhotos(): void;
  replacePhoto(id: string): void;
  /** `null` while the photo is not loaded. */
  photoSize(assetId: string): PhotoSize | null;
  /** The middle of what is on screen, in design pixels. */
  middle(): Point;
  report(message: string, action?: { label: string; run: () => void }): void;
  /** Removes and restores the backgrounds of photos. */
  cutouts: Pick<
    PhotoCutouts,
    'available' | 'remove' | 'restore' | 'isWorking' | 'isKnown' | 'isCutout' | 'hasOriginal'
  >;
  /** Opens a photo in the PNG creator. */
  editCutout(id: string): void;
}

export interface Command {
  id: string;
  label: string;
  isEnabled(store: EditorStore): boolean;
  run(store: EditorStore, shell: Shell): void;
}

const ZOOM_STEP = 1.25;

/** What "select all" takes: not what is hidden, and not what only the layers panel can select. */
const selectable = (store: EditorStore) =>
  store.doc.items.filter((item) => item.visible && canSelectOnCanvas(item));

/** The selected item, if it is one photo or one empty frame. */
export function selectedFrame({ doc, selection }: EditorStore): PhotoItem | null {
  if (selection.length !== 1) return null;
  const item = doc.items.find((item) => item.id === selection[0]);
  return item?.kind === 'photo' ? item : null;
}

export type FilledFrame = PhotoItem & { content: NonNullable<PhotoItem['content']> };

/** The selected item, if it is one photo. An empty frame is none. */
export function selectedPhoto(store: EditorStore): FilledFrame | null {
  const frame = selectedFrame(store);
  return frame?.content ? (frame as FilledFrame) : null;
}

export type CutoutCommand = 'removeBackground' | 'restoreBackground' | 'editCutout';

/** What can be done about the background of the selected photo, the main one first. */
export function cutoutCommands(store: EditorStore, { cutouts }: Shell): CutoutCommand[] {
  const photo = selectedPhoto(store);
  if (!photo) return [];
  const { assetId } = photo.content;
  if (cutouts.hasOriginal(assetId)) return ['restoreBackground', 'editCutout'];
  if (cutouts.isCutout(assetId) || !cutouts.available) return ['editCutout'];
  return ['removeBackground', 'editCutout'];
}

/** Whether the background of the selected photo is being removed, or not known yet. */
export function isCutoutBusy(store: EditorStore, { cutouts }: Shell): boolean {
  const photo = selectedPhoto(store);
  if (!photo) return false;
  return cutouts.isWorking(photo.id) || !cutouts.isKnown(photo.content.assetId);
}

/** The selected item, if it is one text. */
export function selectedText({ doc, selection }: EditorStore): TextItem | null {
  if (selection.length !== 1) return null;
  const item = doc.items.find((item) => item.id === selection[0]);
  return item?.kind === 'text' ? item : null;
}

/** Bold or italic of the selected texts, also while one is typed in. */
function styleText(
  id: string,
  label: string,
  edit: (doc: DesignDoc, ids: readonly string[]) => DesignDoc
) {
  return {
    id,
    label,
    isEnabled: (store) =>
      textsOf(store.doc, store.selection).length > 0 &&
      edit(store.doc, store.selection) !== store.doc,
    run: (store) => store.change(label, (doc) => edit(doc, store.selection))
  } satisfies Command;
}

/** What the lock button does next. */
export const lockLabel = ({ doc }: EditorStore, ids: readonly string[]) =>
  areLocked(doc, ids) ? 'Unlock' : 'Lock';

/** What the lock button of these items does, as one undo step. */
export function pressLock(store: EditorStore, ids: readonly string[]) {
  store.commit(lockLabel(store, ids), (doc) => toggleLock(doc, ids));
}

const unlock = (store: EditorStore, ids: readonly string[]) =>
  store.commit('Unlock', (doc) => setLock(doc, ids, 'none'));

/** The menu of the lock button of these items. */
export function lockChoices(
  store: EditorStore,
  ids: readonly string[],
  onchosen?: () => void
): MenuChoices {
  const items = itemsOf(store.doc, ids);
  const lock = items[0]?.lock ?? null;
  return {
    name: 'Lock',
    value: items.every((item) => item.lock === lock) ? lock : null,
    choices: [
      { value: 'none', label: 'Unlocked' },
      {
        value: 'position',
        label: 'Lock position',
        hint: 'Stays in place. You can still change the photo.'
      },
      { value: 'all', label: 'Lock everything', hint: 'Cannot be selected on the canvas.' }
    ],
    onchoose: (value) => {
      const lock = value as Lock;
      if (lock === 'none') unlock(store, ids);
      else store.commit('Lock', (doc) => setLock(doc, ids, lock));
      onchosen?.();
    }
  };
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

/** An edit of the whole selection, as one step. Off when it would change nothing. */
function arrange(
  id: string,
  label: string,
  edit: (doc: DesignDoc, ids: readonly string[]) => DesignDoc
) {
  return {
    id,
    label,
    isEnabled: (store) => edit(store.doc, store.selection) !== store.doc,
    run: (store) => store.commit(label, (doc) => edit(doc, store.selection))
  } satisfies Command;
}

const align = (id: string, label: string, to: Alignment) =>
  arrange(id, label, (doc, ids) => alignItems(doc, ids, to));

/** Quick presses are one undo step, whatever their direction. */
function nudge(id: string, dx: number, dy: number) {
  return {
    id,
    label: `Move by ${Math.abs(dx + dy)} px`,
    isEnabled: (store) =>
      store.adjusting !== null || itemsOf(store.doc, store.selection).some(canTransform),
    run: (store, shell) => {
      if (store.adjusting === null) {
        const edit = (doc: DesignDoc) => moveItems(doc, store.selection, dx, dy);
        store.commit('Move', edit, { coalesce: 'nudge' });
        return;
      }
      // The frame stays, and the photo moves in it.
      const photo = selectedPhoto(store);
      const size = photo && shell.photoSize(photo.content.assetId);
      if (!size) return;
      const to = { x: photo.x + dx, y: photo.y + dy };
      store.change('Move', (doc) => movePhoto(doc, photo.id, size, { from: photo, to }));
    }
  } satisfies Command;
}

/** An edit of the selected photo that needs nothing else. */
function editPhoto(
  id: string,
  label: string,
  edit: (doc: DesignDoc, id: string) => DesignDoc,
  /** Whether it stays on when there is nothing to change, as one of two choices does. */
  always = false
) {
  const edited = (store: EditorStore) => {
    const photo = selectedPhoto(store);
    return photo ? edit(store.doc, photo.id) : store.doc;
  };
  return {
    id,
    label,
    isEnabled: (store) => {
      const photo = selectedPhoto(store);
      return photo !== null && canEdit(photo) && (always || edited(store) !== store.doc);
    },
    run: (store) => store.change(label, () => edited(store))
  } satisfies Command;
}

/** Something about the background of the selected photo, which also ends adjusting it. */
function background(id: string, label: string, run: (id: string, shell: Shell) => void) {
  return {
    id,
    label,
    isEnabled: (store) => {
      const photo = selectedPhoto(store);
      return store.live === null && photo !== null && canEdit(photo);
    },
    run: (store, shell) => {
      const photo = selectedPhoto(store);
      if (!photo) return;
      store.finish();
      run(photo.id, shell);
    }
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
    run: (store) => duplicateSelection(store)
  },
  copy: {
    id: 'copy',
    label: 'Copy',
    isEnabled: (store) => store.selection.length > 0,
    run: (_, shell) => shell.clipboard('copy')
  },
  cut: {
    id: 'cut',
    label: 'Cut',
    // Also for what is locked, to say why it stays.
    isEnabled: (store) => store.selection.length > 0,
    run: (_, shell) => shell.clipboard('cut')
  },
  // Only for the list of shortcuts: a page cannot start a paste.
  paste: {
    id: 'paste',
    label: 'Paste',
    isEnabled: () => false,
    run: () => {}
  },
  delete: {
    id: 'delete',
    label: 'Delete',
    // Also for what is locked, to say why it stays.
    isEnabled: (store) => store.selection.length > 0,
    run: (store, shell) => {
      const { doc, selection } = store;
      if (itemsOf(doc, selection).some(canDelete)) {
        store.commit('Delete', (doc) => removeItems(doc, selection));
        return;
      }
      const them = selection.length > 1 ? 'them' : 'it';
      shell.report(`Locked. Unlock ${them} to delete.`, {
        label: 'Unlock',
        run: () => unlock(store, selection)
      });
    }
  },
  toggleLock: {
    id: 'toggleLock',
    label: 'Lock or unlock',
    isEnabled: (store) => store.selection.length > 0,
    run: (store) => pressLock(store, store.selection)
  },
  unlockAll: {
    id: 'unlockAll',
    label: 'Unlock all',
    isEnabled: (store) => store.doc.items.some((item) => item.lock !== 'none'),
    run: (store) =>
      store.commit('Unlock all', (doc) =>
        setLock(
          doc,
          doc.items.map((item) => item.id),
          'none'
        )
      )
  },
  selectAll: {
    id: 'selectAll',
    label: 'Select all',
    isEnabled: (store) => selectable(store).length > 0,
    run: (store) => {
      const ids = selectable(store).map((item) => item.id);
      // Of a group all members, as a click takes them.
      store.selection = withGroups(store.doc, ids);
    }
  },
  selectNone: {
    id: 'selectNone',
    label: 'Select nothing',
    isEnabled: (store) =>
      store.selection.length > 0 || store.tool === 'shape' || store.tool === 'text',
    run: (store) => {
      // Escape gives up what is open first.
      if (store.adjusting !== null) store.cancel();
      else if (store.tool === 'shape' || store.tool === 'text') store.tool = 'select';
      else if (enteredGroup(store.doc, store.selection) !== null) {
        // Back from one member to its group.
        store.selection = withGroups(store.doc, store.selection);
      } else store.selection = [];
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
  removeBackground: background('removeBackground', 'Remove background', (id, { cutouts }) =>
    cutouts.remove(id)
  ),
  restoreBackground: background('restoreBackground', 'Restore background', (id, { cutouts }) =>
    cutouts.restore(id)
  ),
  editCutout: background('editCutout', 'Edit cutout', (id, shell) => shell.editCutout(id)),
  addFrame: {
    id: 'addFrame',
    label: 'Add empty frame',
    isEnabled: (store) => store.live === null,
    run: (store, shell) => {
      const at = shell.middle();
      let id = '';
      store.commit('Add empty frame', (doc) => {
        const added = addFrame(doc, at);
        id = added.id;
        return added.doc;
      });
      store.selection = [id];
    }
  },
  useAsFrame: {
    id: 'useAsFrame',
    label: 'Use as photo frame',
    isEnabled: (store) => {
      const [id] = store.selection;
      return store.selection.length === 1 && useAsFrame(store.doc, id!) !== store.doc;
    },
    run: (store) => {
      const [id] = store.selection;
      store.commit('Use as photo frame', (doc) => useAsFrame(doc, id!));
    }
  },
  // Also the way out: Enter goes in and, when all is well, out again.
  adjustPhoto: {
    id: 'adjustPhoto',
    label: 'Adjust photo',
    isEnabled: (store) => {
      if (store.adjusting !== null) return true;
      const photo = selectedPhoto(store);
      return store.live === null && photo !== null && photo.visible && canEdit(photo);
    },
    run: (store) => {
      if (store.adjusting !== null) {
        store.finish();
        return;
      }
      const photo = selectedPhoto(store);
      if (!photo) return;
      // The hand tool would take the drags.
      store.tool = 'select';
      store.adjustPhoto(photo.id);
    }
  },
  cancelAdjust: {
    id: 'cancelAdjust',
    label: 'Cancel',
    isEnabled: (store) => store.adjusting !== null,
    run: (store) => store.cancel()
  },
  fillFrame: editPhoto('fillFrame', 'Fill', (doc, id) => setFit(doc, id, 'cover'), true),
  fitInFrame: editPhoto('fitInFrame', 'Fit', (doc, id) => setFit(doc, id, 'contain'), true),
  resetPosition: editPhoto('resetPosition', 'Reset position', resetPosition),
  matchRatio: {
    id: 'matchRatio',
    label: 'Match photo ratio',
    isEnabled: (store) => {
      const photo = selectedPhoto(store);
      return photo !== null && canTransform(photo);
    },
    run: (store, shell) => {
      const photo = selectedPhoto(store);
      if (!photo) return;
      const size = shell.photoSize(photo.content.assetId);
      if (size) store.change('Match photo ratio', (doc) => matchRatio(doc, photo.id, size));
      else shell.report('This photo is not loaded yet, so its ratio is not known. Try again.');
    }
  },
  copyLook: {
    id: 'copyLook',
    label: 'Copy look',
    isEnabled: (store) => photosOf(store.doc, store.selection).length === 1,
    run: (store) => {
      const [photo] = photosOf(store.doc, store.selection);
      if (photo) copiedLook.current = lookOf(photo);
    }
  },
  pasteLook: {
    id: 'pasteLook',
    label: 'Paste look',
    isEnabled: (store) => {
      const look = copiedLook.current;
      return look !== null && applyLook(store.doc, store.selection, look) !== store.doc;
    },
    run: (store) => {
      const look = copiedLook.current;
      if (look) store.change('Paste look', (doc) => applyLook(doc, store.selection, look));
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
  group: arrange('group', 'Group', group),
  ungroup: {
    id: 'ungroup',
    label: 'Ungroup',
    isEnabled: (store) => groupsOf(store.doc, store.selection).size > 0,
    run: (store) => store.commit('Ungroup', (doc) => ungroupItems(doc, store.selection))
  },
  alignLeft: align('alignLeft', 'Align left', 'left'),
  alignCenter: align('alignCenter', 'Align centre', 'center'),
  alignRight: align('alignRight', 'Align right', 'right'),
  alignTop: align('alignTop', 'Align top', 'top'),
  alignMiddle: align('alignMiddle', 'Align middle', 'middle'),
  alignBottom: align('alignBottom', 'Align bottom', 'bottom'),
  distributeX: arrange('distributeX', 'Distribute horizontally', (doc, ids) =>
    distributeItems(doc, ids, 'x')
  ),
  distributeY: arrange('distributeY', 'Distribute vertically', (doc, ids) =>
    distributeItems(doc, ids, 'y')
  ),
  selectTool: chooseTool('selectTool', 'Select tool', 'select'),
  handTool: chooseTool('handTool', 'Hand tool', 'hand'),
  shapeTool: {
    ...chooseTool('shapeTool', 'Shape tool', 'shape'),
    run: (store) => {
      // A photo that is being adjusted would be left without its gestures.
      if (store.adjusting !== null) store.finish();
      store.tool = 'shape';
    }
  },
  textTool: {
    ...chooseTool('textTool', 'Text tool', 'text'),
    run: (store) => {
      store.finish();
      store.tool = 'text';
    }
  },
  addText: {
    id: 'addText',
    label: 'Add text',
    isEnabled: (store) => store.live === null,
    run: (store, shell) => addText(store, shell.middle())
  },
  editText: {
    id: 'editText',
    label: 'Edit text',
    isEnabled: (store) => {
      const text = selectedText(store);
      return store.live === null && text !== null && text.visible && canEdit(text);
    },
    run: (store) => {
      const text = selectedText(store);
      if (!text) return;
      store.tool = 'select';
      store.editText(text.id);
    }
  },
  bold: styleText('bold', 'Bold', toggleBold),
  italic: styleText('italic', 'Italic', toggleItalic),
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
  export: {
    id: 'export',
    label: 'Export',
    isEnabled: () => true,
    run: (store, shell) => {
      // What is being typed or adjusted is part of the picture.
      store.finish();
      shell.export();
    }
  },
  showShortcuts: {
    id: 'showShortcuts',
    label: 'Keyboard shortcuts',
    isEnabled: () => true,
    run: (_, shell) => shell.showShortcuts()
  }
} satisfies Record<string, Command>;

export type CommandId = keyof typeof commands;
