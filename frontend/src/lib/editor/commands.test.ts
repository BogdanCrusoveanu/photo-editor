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

/** For commands that ask nothing of the editor around the store. */
const noShell = {} as Shell;

const order = (store: EditorStore) => store.doc.items.map((item) => item.id).join('');
const locks = (store: EditorStore) => store.doc.items.map((item) => item.lock);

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

test('delete leaves locked items', () => {
  const store = open();
  expect(commands.delete.isEnabled(store)).toBe(false);
  store.selection = ['a', 'b'];
  expect(commands.delete.isEnabled(store)).toBe(true);
  commands.delete.run(store, noShell);
  expect(order(store)).toBe('bcd');
  expect(store.selection).toEqual(['b']);
  expect(store.undoLabel).toBe('Delete');
});

test('delete of only locked items says so and offers to unlock them', () => {
  const store = open();
  const report = vi.fn<Shell['report']>();
  const shell = { report } as unknown as Shell;
  store.selection = ['b'];
  expect(commands.delete.isEnabled(store)).toBe(true);
  commands.delete.run(store, shell);
  expect(store.canUndo).toBe(false);
  const [message, action] = report.mock.calls[0]!;
  expect(message).toBe('Locked. Unlock it to delete.');
  expect(action!.label).toBe('Unlock');
  // It is for what was to be deleted, whatever is selected by then.
  store.selection = ['a'];
  action!.run();
  expect(locks(store)).toEqual(['none', 'none', 'none', 'none']);
  expect(order(store)).toBe('abcd');

  store.undo();
  store.selection = ['b'];
  commands.toggleLock.run(store);
  expect(store.undoLabel).toBe('Unlock');

  store.selection = ['a', 'b'];
  commands.toggleLock.run(store);
  commands.delete.run(store, shell);
  expect(report.mock.calls[1]![0]).toBe('Locked. Unlock them to delete.');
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
  commands[name].run(store, noShell);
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

describe('a photo in its frame', () => {
  const content = { assetId: 'x', fit: 'cover', zoom: 2, panX: 0.5, panY: 0 } as const;
  const openPhoto = (more: Partial<PhotoItem> = {}) => {
    const photo = createPhoto({ id: 'p', x: 300, y: 300, w: 200, h: 200, content, ...more });
    const store = new EditorStore(createDoc({ width: 800, height: 600, items: [photo] }));
    store.selection = ['p'];
    return { store, item: () => store.doc.items[0] as PhotoItem };
  };
  const shellWith = (size: { width: number; height: number } | null) => {
    const report = vi.fn();
    return { report, shell: { photoSize: () => size, report } as unknown as Shell };
  };

  test('fills or fits, and goes back to the middle', () => {
    const { store, item } = openPhoto({ lock: 'position' });
    commands.fitInFrame.run(store);
    expect(item().content).toEqual({ ...content, fit: 'contain' });
    // Two choices: the one that is on stays a button.
    expect(commands.fitInFrame.isEnabled(store)).toBe(true);
    commands.resetPosition.run(store);
    expect(item().content).toEqual({ ...content, fit: 'contain', zoom: 1, panX: 0 });
    expect(commands.resetPosition.isEnabled(store)).toBe(false);
    commands.fillFrame.run(store);
    expect(item().content!.fit).toBe('cover');
    for (const label of ['Fill', 'Reset position', 'Fit']) {
      expect(store.undoLabel).toBe(label);
      store.undo();
    }
    expect(store.canUndo).toBe(false);
  });

  test('can give the frame its ratio, when it is loaded and the frame is free', () => {
    const { store, item } = openPhoto();
    const waiting = shellWith(null);
    commands.matchRatio.run(store, waiting.shell);
    expect(waiting.report).toHaveBeenCalledOnce();
    expect(store.canUndo).toBe(false);
    commands.matchRatio.run(store, shellWith({ width: 400, height: 100 }).shell);
    expect(item()).toMatchObject({ x: 300, y: 300, w: 200, h: 50, content: { zoom: 1, panX: 0 } });
    expect(commands.matchRatio.isEnabled(openPhoto({ lock: 'position' }).store)).toBe(false);
  });

  test('needs a photo that can be changed', () => {
    const names = [
      'adjustPhoto',
      'fillFrame',
      'fitInFrame',
      'resetPosition',
      'matchRatio'
    ] as const;
    const enabled = (more: Partial<PhotoItem>) =>
      names.filter((name) => commands[name].isEnabled(openPhoto(more).store));
    expect(enabled({})).toEqual(names);
    expect(enabled({ lock: 'position' })).toEqual(names.slice(0, 4));
    expect(enabled({ lock: 'all' })).toEqual([]);
    expect(enabled({ content: null })).toEqual([]);
    expect(enabled({ visible: false })).not.toContain('adjustPhoto');
  });

  test('is adjusted with the select tool, and the arrows then move it and not the frame', () => {
    const { store, item } = openPhoto({ lock: 'position' });
    const { shell } = shellWith({ width: 200, height: 200 });
    store.tool = 'hand';
    commands.adjustPhoto.run(store);
    expect([store.tool, store.adjusting]).toEqual(['select', 'p']);
    expect(commands.nudgeRight.isEnabled(store)).toBe(true);
    commands.nudgeRight.run(store, shell);
    commands.nudgeRightFar.run(store, shell);
    // There are 100 px on each side of the middle.
    expect(item()).toMatchObject({ x: 300, y: 300, content: { panX: 0.61 } });
    commands.resetPosition.run(store);
    expect(store.adjusting).toBe('p');
    commands.cancelAdjust.run(store);
    expect(item().content).toEqual(content);
    expect(commands.cancelAdjust.isEnabled(store)).toBe(false);
  });
});

test('an empty frame is added in the middle of the view, and is selected', () => {
  const store = open();
  const shell = { middle: () => ({ x: 400, y: 500 }) } as unknown as Shell;
  commands.addFrame.run(store, shell);
  const frame = store.doc.items.at(-1)!;
  expect(frame).toMatchObject({ kind: 'photo', x: 400, y: 500, content: null });
  expect(store.selection).toEqual([frame.id]);
  store.undo();
  expect(store.canUndo).toBe(false);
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

test('zoom, fit, save, export and help are asked of the editor around the store', () => {
  const store = open();
  store.view = { zoom: 2, x: 0, y: 0 };
  const shell = {
    zoomTo: vi.fn(),
    fit: vi.fn(),
    save: vi.fn(),
    showShortcuts: vi.fn(),
    export: vi.fn(),
    addPhotos: vi.fn(),
    replacePhoto: vi.fn(),
    clipboard: vi.fn(),
    photoSize: vi.fn(),
    middle: vi.fn(),
    report: vi.fn(),
    editCutout: vi.fn(),
    cutouts: {} as Shell['cutouts']
  };
  const names = [
    'zoomIn',
    'zoomOut',
    'zoomFull',
    'zoomFit',
    'save',
    'showShortcuts',
    'export',
    'addPhotos'
  ] as const;
  for (const name of names) {
    expect(commands[name].isEnabled(store)).toBe(true);
    commands[name].run(store, shell satisfies Shell);
  }
  expect(shell.zoomTo.mock.calls).toEqual([[2.5], [1.6], [1]]);
  for (const call of [shell.fit, shell.save, shell.showShortcuts, shell.export, shell.addPhotos]) {
    expect(call).toHaveBeenCalledTimes(1);
  }
  expect(store.canUndo).toBe(false);
});

test('align and distribute are one undo step each', () => {
  const at = (id: string, x: number) => createShape({ id, x, y: x, w: 100, h: 100 });
  const store = new EditorStore(createDoc({ items: [at('a', 100), at('b', 200), at('c', 700)] }));
  const before = store.doc;
  store.selection = ['a', 'b', 'c'];
  for (const command of [commands.distributeX, commands.alignTop]) {
    const was = store.doc;
    command.run(store);
    expect(store.undoLabel).toBe(command.label);
    expect(command.isEnabled(store)).toBe(false);
    store.undo();
    expect(store.doc).toBe(was);
    store.redo();
  }
  store.undo();
  store.undo();
  expect(store.doc).toBe(before);
  expect(store.canUndo).toBe(false);
});

test('Escape goes from one member back to its group, then selects nothing', () => {
  const items = ['a', 'b'].map((id) => createShape({ id, groupId: 'g' }));
  const store = new EditorStore(createDoc({ items }));
  store.selection = ['b'];
  commands.selectNone.run(store);
  expect(store.selection).toEqual(['b', 'a']);
  commands.selectNone.run(store);
  expect(store.selection).toEqual([]);
});

test('select all takes all members of a group, also a hidden and a locked one', () => {
  const items = [
    createShape({ id: 'a', groupId: 'g' }),
    createShape({ id: 'b', groupId: 'g', visible: false }),
    createShape({ id: 'c', groupId: 'g', lock: 'all' })
  ];
  const store = new EditorStore(createDoc({ items }));
  commands.selectAll.run(store);
  expect(store.selection).toEqual(['a', 'b', 'c']);
});
