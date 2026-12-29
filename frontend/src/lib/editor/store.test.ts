import { describe, expect, test } from 'vitest';
import { createDoc, createPhoto, createShape, createText } from '#lib/doc/create.ts';
import {
  addItems,
  moveItems,
  removeItems,
  renameItem,
  reorderItems,
  setLock,
  setVisible,
  updateItems
} from '#lib/doc/ops.ts';
import type { DesignDoc, Lock } from '#lib/doc/types.ts';
import { EditorStore } from './store.svelte.ts';

const sample = () => createDoc({ items: [createPhoto({ id: 'a' }), createShape({ id: 'b' })] });

const move = (dx: number) => (doc: DesignDoc) => moveItems(doc, ['a'], dx, 0);

test('3 edits, 3 undos and 3 redos give the very same documents', () => {
  const store = new EditorStore(sample());
  const docs = [store.doc];
  for (let n = 0; n < 3; n++) {
    store.commit('Move', move(10));
    docs.push(store.doc);
  }
  for (let n = 2; n >= 0; n--) {
    store.undo();
    expect(store.doc).toBe(docs[n]);
  }
  expect(store.canUndo).toBe(false);
  for (let n = 1; n <= 3; n++) {
    store.redo();
    expect(store.doc).toBe(docs[n]);
  }
  expect(store.canRedo).toBe(false);
});

test('the labels say what undo and redo would do', () => {
  const store = new EditorStore(sample());
  expect([store.canUndo, store.canRedo]).toEqual([false, false]);
  store.commit('Move', move(10));
  expect([store.undoLabel, store.redoLabel]).toEqual(['Move', undefined]);
  store.undo();
  expect([store.undoLabel, store.redoLabel]).toEqual([undefined, 'Move']);
});

test('an edit that changes nothing adds no entry and keeps redo', () => {
  const store = new EditorStore(sample());
  store.commit('Move', move(10));
  store.undo();
  store.commit('Move', move(0));
  expect(store.canUndo).toBe(false);
  expect(store.canRedo).toBe(true);
});

test('an edit after undo clears redo', () => {
  const store = new EditorStore(sample());
  store.commit('Move', move(10));
  store.undo();
  store.commit('Move', move(20));
  expect(store.canRedo).toBe(false);
});

test('commits with the same key share an entry', () => {
  let time = 0;
  const store = new EditorStore(sample(), { now: () => time });
  const first = store.doc;
  store.commit('Nudge', move(1), { coalesce: 'nudge' });
  time = 500;
  store.commit('Nudge', move(1), { coalesce: 'nudge' });
  store.undo();
  expect(store.doc).toBe(first);
  expect(store.canUndo).toBe(false);
});

describe('a change made of previews', () => {
  test('100 previews make one entry, each starting from the document at begin', () => {
    const store = new EditorStore(sample());
    const first = store.doc;
    store.begin();
    for (let n = 1; n <= 100; n++) store.preview(move(n));
    store.end('Move');
    expect(store.doc.items[0]!.x).toBe(100);
    expect(store.undoLabel).toBe('Move');
    store.undo();
    expect(store.doc).toBe(first);
    expect(store.canUndo).toBe(false);
  });

  test('cancel makes no entry and restores document and selection', () => {
    const store = new EditorStore(sample());
    const first = store.doc;
    store.selection = ['a'];
    store.begin();
    store.preview((doc) => removeItems(doc, ['a']));
    expect(store.selection).toEqual([]);
    store.cancel();
    expect(store.doc).toBe(first);
    expect(store.selection).toEqual(['a']);
    expect(store.canUndo).toBe(false);
  });

  test('ending where it began adds no entry', () => {
    const store = new EditorStore(sample());
    store.begin();
    store.preview(move(10));
    store.preview(move(0));
    store.end('Move');
    expect(store.canUndo).toBe(false);
  });

  test('a second begin ends the first change', () => {
    const store = new EditorStore(sample());
    const first = store.doc;
    store.begin('Move');
    store.preview(move(10));
    const second = store.doc;
    store.begin();
    store.preview(move(10));
    store.end('Move again');
    expect(store.doc.items[0]!.x).toBe(20);
    store.undo();
    expect(store.doc).toBe(second);
    expect(store.undoLabel).toBe('Move');
    store.undo();
    expect(store.doc).toBe(first);
  });

  test('redo ends an open change first, which leaves nothing to redo', () => {
    const store = new EditorStore(sample());
    store.commit('Move', move(10));
    store.undo();
    store.begin('Drag');
    store.preview(move(5));
    store.redo();
    expect(store.doc.items[0]!.x).toBe(5);
    expect([store.undoLabel, store.redoLabel]).toEqual(['Drag', undefined]);
  });

  test.each(['commit', 'undo'] as const)('%s ends an open change first', (action) => {
    const store = new EditorStore(sample());
    const first = store.doc;
    store.begin('Move');
    store.preview(move(10));
    const moved = store.doc;
    if (action === 'commit') {
      store.commit('Delete', (doc) => removeItems(doc, ['b']));
      store.undo();
      expect(store.doc).toBe(moved);
    }
    store.undo();
    expect(store.doc).toBe(first);
    // Events of the drag that still arrive do nothing.
    store.preview(move(30));
    store.end('Move');
    expect(store.doc).toBe(first);
  });
});

describe('selection', () => {
  test('loses the ids of items that disappear, and undo brings them back', () => {
    const store = new EditorStore(sample());
    store.selection = ['a', 'b'];
    store.commit('Delete', (doc) => removeItems(doc, ['a']));
    expect(store.selection).toEqual(['b']);
    store.undo();
    expect(store.selection).toEqual(['a', 'b']);
  });

  test('loses an added item when the addition is undone', () => {
    const store = new EditorStore(sample());
    store.commit('Add', (doc) => addItems(doc, [createText({ id: 'c' })]));
    store.selection = ['c'];
    store.mode = { kind: 'editText', id: 'c', isNew: false };
    store.undo();
    expect(store.selection).toEqual([]);
    expect(store.mode).toEqual({ kind: 'normal' });
    store.redo();
    expect(store.selection).toEqual(['c']);
  });

  test('what the layers panel points at is forgotten when it goes away', () => {
    const store = new EditorStore(sample());
    store.hovered = 'a';
    store.commit('Move', move(10));
    expect(store.hovered).toBe('a');
    store.commit('Delete', (doc) => removeItems(doc, ['a']));
    expect(store.hovered).toBe(null);
    store.undo();
    expect(store.hovered).toBe(null);
  });

  test('view and tool are not part of undo', () => {
    const store = new EditorStore(sample());
    store.commit('Move', move(10));
    store.view = { zoom: 2, x: 5, y: 5 };
    store.tool = 'hand';
    store.undo();
    expect(store.view).toEqual({ zoom: 2, x: 5, y: 5 });
    expect(store.tool).toBe('hand');
  });
});

test('500 random edits can all be undone, back to the first document', () => {
  // A fixed seed, so that a failure can be repeated.
  let seed = 1;
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const locks: Lock[] = ['none', 'none', 'position', 'all'];

  const first = sample();
  const store = new EditorStore(first, { limit: 500 });
  const docs = [first];

  for (let n = 0; docs.length <= 500; n++) {
    const ids = store.doc.items.map((item) => item.id);
    const id = ids[random(ids.length)] ?? 'none';
    const edits: ((doc: DesignDoc) => DesignDoc)[] = [
      (doc) => addItems(doc, [createShape({ id: `n${n}` })], random(ids.length + 1)),
      (doc) => removeItems(doc, [id]),
      (doc) => moveItems(doc, [id], random(21) - 10, random(21) - 10),
      (doc) => updateItems(doc, [id], { rotation: random(360), opacity: random(11) / 10 }),
      (doc) => reorderItems(doc, [id], random(ids.length + 1)),
      (doc) => setLock(doc, [id], locks[random(locks.length)]!),
      (doc) => setVisible(doc, [id], random(2) === 0),
      (doc) => renameItem(doc, id, `name ${random(5)}`)
    ];
    const before = store.doc;
    store.commit('Edit', edits[random(edits.length)]!);
    if (store.doc !== before) docs.push(store.doc);
  }

  for (let n = docs.length - 2; n >= 0; n--) {
    store.undo();
    expect(store.doc).toBe(docs[n]);
  }
  expect(store.doc).toBe(first);
  expect(store.canUndo).toBe(false);
});

test('knows every document that can come back', () => {
  const store = new EditorStore(sample());
  const first = store.doc;
  store.commit('Move', move(10));
  const second = store.doc;
  store.commit('Move', move(10));
  const third = store.doc;
  store.undo();
  expect(new Set(store.reachable)).toEqual(new Set([first, second, third]));
  store.begin('Move');
  store.preview(move(30));
  expect(store.reachable).toContain(store.doc);
  expect(store.reachable).toContain(second);
  store.end('Move');
  // A new step takes the place of what redo had.
  expect(store.reachable).not.toContain(third);
});

describe('rewrite', () => {
  const rename = (doc: DesignDoc) => renameItem(doc, 'a', 'New');

  test('changes the design and what undo and redo go to, without a step', () => {
    const store = new EditorStore(sample());
    store.commit('Move', move(10));
    store.commit('Move', move(10));
    store.undo();
    store.selection = ['b'];
    store.rewrite(rename);
    expect(store.doc.items[0]).toMatchObject({ name: 'New', x: 10 });
    expect(store.selection).toEqual(['b']);
    store.redo();
    expect(store.doc.items[0]).toMatchObject({ name: 'New', x: 20 });
    store.undo();
    store.undo();
    expect(store.doc.items[0]).toMatchObject({ name: 'New', x: 0 });
    expect(store.canUndo).toBe(false);
  });

  test('keeps the very same document if there is nothing to change', () => {
    const store = new EditorStore(sample());
    const { doc } = store;
    store.rewrite((doc) => doc);
    expect(store.doc).toBe(doc);
  });

  test('reaches a change that is open, which goes on', () => {
    const store = new EditorStore(sample());
    store.begin('Move');
    store.preview(move(10));
    store.rewrite(rename);
    expect(store.isChanging).toBe(true);
    expect(store.doc.items[0]).toMatchObject({ name: 'New', x: 10 });
    store.preview(move(20));
    expect(store.doc.items[0]).toMatchObject({ name: 'New', x: 20 });
    store.cancel();
    expect(store.doc.items[0]).toMatchObject({ name: 'New', x: 0 });
  });

  test('is not taken for the change that is open', () => {
    const store = new EditorStore(sample());
    store.begin('Move');
    store.rewrite(rename);
    store.end('Move');
    expect(store.doc.items[0]).toMatchObject({ name: 'New' });
    expect(store.canUndo).toBe(false);
  });
});

test('a text that is left empty leaves no group of one behind', () => {
  const items = [createText({ id: 't', groupId: 'g' }), createShape({ id: 's', groupId: 'g' })];
  const store = new EditorStore(createDoc({ items }));
  store.editText('t');
  store.preview((doc) => updateItems(doc, ['t'], { text: '' }));
  store.finish();
  expect(store.doc.items.map((item) => [item.id, item.groupId])).toEqual([['s', null]]);
});
