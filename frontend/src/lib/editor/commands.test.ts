import { describe, expect, test, vi } from 'vitest';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import type { PhotoItem } from '#lib/doc/types.ts';
import { commands, type Shell } from './commands.ts';
import { EditorStore } from './store.svelte.ts';

/** Back to front: a, b (locked), c, d (hidden). */
const open = () =>
  new EditorStore(
    createDoc({
      items: [
        createShape({ id: 'a' }),
        createShape({ id: 'b', lock: 'all' }),
        createShape({ id: 'c' }),
        createShape({ id: 'd', visible: false })
      ]
    })
  );

const order = (store: EditorStore) => store.doc.items.map((item) => item.id).join('');

test('every command is listed under its id', () => {
  for (const [key, command] of Object.entries(commands)) expect(command.id).toBe(key);
});

test('select all takes what can be selected on the canvas and is visible', () => {
  const store = open();
  commands.selectAll.run(store);
  expect(store.selection).toEqual(['a', 'c']);
  expect(commands.selectNone.isEnabled(store)).toBe(true);
  commands.selectNone.run(store);
  expect(store.selection).toEqual([]);
  expect(commands.selectNone.isEnabled(store)).toBe(false);
  expect(store.canUndo).toBe(false);
});

test('delete leaves locked items and is off when only those are selected', () => {
  const store = open();
  expect(commands.delete.isEnabled(store)).toBe(false);
  store.selection = ['b'];
  expect(commands.delete.isEnabled(store)).toBe(false);
  store.selection = ['a', 'b'];
  expect(commands.delete.isEnabled(store)).toBe(true);
  commands.delete.run(store);
  expect(order(store)).toBe('bcd');
  expect(store.selection).toEqual(['b']);
  expect(store.undoLabel).toBe('Delete');
});

test.each([
  ['forward', 'bacd'],
  ['toFront', 'bcda'],
  ['backward', 'abcd'],
  ['toBack', 'abcd']
] as const)('%s moves the selection', (name, expected) => {
  const store = open();
  store.selection = ['a'];
  const command = commands[name];
  expect(command.isEnabled(store)).toBe(expected !== 'abcd');
  command.run(store);
  expect(order(store)).toBe(expected);
  expect(store.canUndo).toBe(expected !== 'abcd');
});

test.each([
  ['backward', 'acbd'],
  ['toBack', 'cabd']
] as const)('%s moves an item that is not at the back', (name, expected) => {
  const store = open();
  store.selection = ['c'];
  expect(commands[name].isEnabled(store)).toBe(true);
  commands[name].run(store);
  expect(order(store)).toBe(expected);
});

test('undo and redo follow the history', () => {
  const store = open();
  expect(commands.undo.isEnabled(store)).toBe(false);
  store.selection = ['a'];
  commands.toFront.run(store);
  commands.undo.run(store);
  expect(order(store)).toBe('abcd');
  expect(commands.redo.isEnabled(store)).toBe(true);
  commands.redo.run(store);
  expect(order(store)).toBe('bcda');
});

test.each([
  ['nudgeLeft', -1, 0],
  ['nudgeRight', 1, 0],
  ['nudgeUp', 0, -1],
  ['nudgeDown', 0, 1],
  ['nudgeLeftFar', -10, 0],
  ['nudgeRightFar', 10, 0],
  ['nudgeUpFar', 0, -10],
  ['nudgeDownFar', 0, 10]
] as const)('%s moves the selection, but nothing that is locked', (name, dx, dy) => {
  const store = open();
  const before = store.doc.items;
  expect(commands[name].isEnabled(store)).toBe(false);
  store.selection = ['b'];
  expect(commands[name].isEnabled(store)).toBe(false);
  store.selection = ['a', 'b'];
  expect(commands[name].isEnabled(store)).toBe(true);
  commands[name].run(store);
  expect(store.doc.items[0]).toEqual({ ...before[0]!, x: before[0]!.x + dx, y: before[0]!.y + dy });
  expect(store.doc.items.slice(1)).toEqual(before.slice(1));
  expect(store.undoLabel).toBe('Move');
});

describe('one selected photo', () => {
  const content = { assetId: 'x', fit: 'cover', zoom: 2, panX: 0, panY: 0 } as const;
  const openPhoto = (more: Partial<PhotoItem> = {}) => {
    const items = [createPhoto({ id: 'p', content, ...more }), createShape({ id: 's' })];
    const store = new EditorStore(createDoc({ width: 800, height: 600, items }));
    store.selection = ['p'];
    return store;
  };
  const enabled = (store: EditorStore) => [
    commands.replacePhoto.isEnabled(store),
    commands.fillDesign.isEnabled(store)
  ];

  test('can be replaced, which the editor around the store does', () => {
    const store = openPhoto({ lock: 'position' });
    const shell = { replacePhoto: vi.fn() } as unknown as Shell;
    commands.replacePhoto.run(store, shell);
    expect(shell.replacePhoto).toHaveBeenCalledExactlyOnceWith('p');
  });

  test('can fill the design, as one undo step', () => {
    const store = openPhoto({ rotation: 20 });
    expect(enabled(store)).toEqual([true, true]);
    commands.fillDesign.run(store);
    expect(store.doc.items[0]).toMatchObject({ x: 400, y: 300, w: 800, h: 600, rotation: 0 });
    expect(commands.fillDesign.isEnabled(store)).toBe(false);
    store.undo();
    expect(store.canUndo).toBe(false);
  });

  test('is needed for both, and its lock counts', () => {
    expect(enabled(openPhoto({ lock: 'position' }))).toEqual([true, false]);
    expect(enabled(openPhoto({ lock: 'all' }))).toEqual([false, false]);
    expect(enabled(openPhoto({ content: null }))).toEqual([false, false]);
    const store = openPhoto();
    for (const selection of [[], ['s'], ['p', 's']]) {
      store.selection = selection;
      expect(enabled(store)).toEqual([false, false]);
    }
  });
});

test('the tools are chosen, but not in the middle of a drag', () => {
  const store = open();
  commands.handTool.run(store);
  expect(store.tool).toBe('hand');
  commands.selectTool.run(store);
  expect(store.tool).toBe('select');
  expect(commands.handTool.isEnabled(store)).toBe(true);
  store.live = { kind: 'move', x: 0, y: 0, w: 1, h: 1, rotation: 0, pointer: { x: 0, y: 0 } };
  expect(commands.handTool.isEnabled(store)).toBe(false);
  expect(commands.selectTool.isEnabled(store)).toBe(false);
});

test('zoom, fit, save and help are asked of the editor around the store', () => {
  const store = open();
  store.view = { zoom: 2, x: 0, y: 0 };
  const shell = {
    zoomTo: vi.fn(),
    fit: vi.fn(),
    save: vi.fn(),
    showShortcuts: vi.fn(),
    addPhotos: vi.fn(),
    replacePhoto: vi.fn()
  };
  const names = [
    'zoomIn',
    'zoomOut',
    'zoomFull',
    'zoomFit',
    'save',
    'showShortcuts',
    'addPhotos'
  ] as const;
  for (const name of names) {
    expect(commands[name].isEnabled(store)).toBe(true);
    commands[name].run(store, shell satisfies Shell);
  }
  expect(shell.zoomTo.mock.calls).toEqual([[2.5], [1.6], [1]]);
  for (const call of [shell.fit, shell.save, shell.showShortcuts, shell.addPhotos]) {
    expect(call).toHaveBeenCalledTimes(1);
  }
  expect(store.canUndo).toBe(false);
});
