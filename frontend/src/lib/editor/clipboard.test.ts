import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '#lib/api/client.ts';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import { moveItems, reorderItems } from '#lib/doc/ops.ts';
import type { Item, PhotoItem } from '#lib/doc/types.ts';
import {
  duplicateSelection,
  ItemClipboard,
  ITEMS_TYPE,
  type ItemClipboardOptions
} from './clipboard.ts';
import { EditorStore } from './store.svelte.ts';

const content = (assetId: string): PhotoItem['content'] => ({
  assetId,
  fit: 'cover',
  zoom: 1,
  panX: 0,
  panY: 0
});

function open(items: Item[], options: Partial<ItemClipboardOptions> = {}) {
  const store = new EditorStore(createDoc({ width: 1000, height: 800, items }));
  const report = vi.fn<ItemClipboardOptions['report']>();
  const clipboard = new ItemClipboard(store, {
    designId: 'one',
    report,
    hasPhoto: async () => true,
    isGone: () => false,
    untilFree: async () => {},
    ...options
  });
  return { store, clipboard, report };
}

/** A clipboard event, and what is on the clipboard. */
function event(data: Record<string, string> = {}, target: object | null = null) {
  const preventDefault = vi.fn();
  return {
    data,
    preventDefault,
    event: {
      target,
      preventDefault,
      clipboardData: {
        getData: (type: string) => data[type] ?? '',
        setData: (type: string, value: string) => (data[type] = value)
      }
    } as unknown as ClipboardEvent
  };
}

const field = { closest: () => ({}) };
const places = (store: EditorStore) => store.doc.items.map(({ x, y }) => [x, y]);
const selected = (store: EditorStore) =>
  store.doc.items.filter((item) => store.selection.includes(item.id));

function copied(items: Item[]) {
  const from = open(items);
  from.store.selection = items.map((item) => item.id);
  const copy = event();
  from.clipboard.copy(copy.event);
  return copy.data;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('copy and cut', () => {
  test('copy writes the items under its own type, and not as text', () => {
    const data = copied([createShape({ id: 'a' })]);
    expect(Object.keys(data)).toEqual([ITEMS_TYPE]);
  });

  test('the browser keeps the event without a selection, and in a field', () => {
    const { store, clipboard } = open([createShape({ id: 'a' })]);
    const nothing = event();
    clipboard.copy(nothing.event);
    store.selection = ['a'];
    const typing = event({}, field);
    clipboard.copy(typing.event);
    clipboard.cut(typing.event);
    expect(nothing.preventDefault).not.toHaveBeenCalled();
    expect(typing.preventDefault).not.toHaveBeenCalled();
    expect(store.doc.items).toHaveLength(1);
  });

  test('the browser keeps the event while text of the page is selected', () => {
    vi.stubGlobal('getSelection', () => ({ isCollapsed: false }));
    const { store, clipboard } = open([createShape({ id: 'a' })]);
    store.selection = ['a'];
    const cut = event();
    clipboard.cut(cut.event);
    expect(cut.preventDefault).not.toHaveBeenCalled();
    expect(store.doc.items).toHaveLength(1);
  });

  test('a text in a field belongs to the field', () => {
    const { store, clipboard } = open([createShape({ id: 'a' })]);
    store.selection = ['a'];
    const copy = event({}, { parentElement: field });
    clipboard.copy(copy.event);
    expect(copy.preventDefault).not.toHaveBeenCalled();
  });

  test('cut removes what it copied and leaves what is locked', () => {
    const { store, clipboard } = open([
      createShape({ id: 'a' }),
      createShape({ id: 'b', lock: 'position' })
    ]);
    store.selection = ['a', 'b'];
    const cut = event();
    clipboard.cut(cut.event);
    expect(JSON.parse(cut.data[ITEMS_TYPE]!).items.map((item: Item) => item.id)).toEqual(['a']);
    expect(store.doc.items.map((item) => item.id)).toEqual(['b']);
    expect(store.undoLabel).toBe('Cut');
  });

  test('cut of only locked items says so and leaves the clipboard', () => {
    const { store, clipboard, report } = open([createShape({ id: 'a', lock: 'all' })]);
    store.selection = ['a'];
    const cut = event();
    clipboard.cut(cut.event);
    expect(cut.data).toEqual({});
    expect(report.mock.calls[0]![0]).toBe('Locked. Unlock it to cut.');
    expect(store.canUndo).toBe(false);
  });
});

describe('paste', () => {
  test('in the same design steps further each time, one undo step each', () => {
    const items = [createShape({ id: 'a', x: 100, y: 100, lock: 'all' })];
    const data = copied(items);
    const { store, clipboard } = open(items);
    expect(clipboard.paste(event(data).event)).toBe(true);
    clipboard.paste(event(data).event);
    expect(places(store)).toEqual([
      [100, 100],
      [124, 124],
      [148, 148]
    ]);
    expect(selected(store)).toEqual([store.doc.items[2]]);
    expect(store.doc.items[2]!.lock).toBe('none');
    store.undo();
    expect(store.doc.items).toHaveLength(2);
  });

  test('in another design goes to the centre as one block, with new groups', () => {
    const data = copied([
      createShape({ id: 'a', x: 0, y: 0, w: 100, h: 100, groupId: 'g' }),
      createShape({ id: 'b', x: 200, y: 0, w: 100, h: 100, groupId: 'g' })
    ]);
    const { store, clipboard } = open([], { designId: 'two' });
    clipboard.paste(event(data).event);
    expect(places(store)).toEqual([
      [400, 400],
      [600, 400]
    ]);
    const [a, b] = store.doc.items;
    expect(a!.groupId).toBe(b!.groupId);
    expect(a!.groupId).not.toBe('g');
    expect(a!.id).not.toBe('a');
    clipboard.paste(event(data).event);
    expect(places(store)[2]).toEqual([424, 424]);
  });

  test('drops the photos that no longer exist, and says so', async () => {
    const data = copied([
      createPhoto({ id: 'a', content: content('gone') }),
      createPhoto({ id: 'b', content: content('here') }),
      createPhoto({ id: 'c' })
    ]);
    const { store, clipboard, report } = open([], {
      designId: 'two',
      hasPhoto: async (id) => id !== 'gone'
    });
    clipboard.paste(event(data).event);
    await vi.waitFor(() => expect(store.doc.items).toHaveLength(2));
    expect(report).toHaveBeenCalledWith('A photo was not pasted, because it was deleted.');
  });

  test('adds nothing when the server cannot tell, and counts no step for it', async () => {
    const data = copied([createPhoto({ id: 'a', x: 100, y: 100, content: content('p') })]);
    const hasPhoto = vi
      .fn<ItemClipboardOptions['hasPhoto']>()
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'Something went wrong.'))
      .mockResolvedValue(true);
    const { store, clipboard, report } = open([], { hasPhoto });
    clipboard.paste(event(data).event);
    await vi.waitFor(() =>
      expect(report).toHaveBeenCalledWith('Nothing was pasted. Something went wrong.')
    );
    expect(store.doc.items).toEqual([]);
    clipboard.paste(event(data).event);
    await vi.waitFor(() => expect(places(store)).toEqual([[124, 124]]));
  });

  test('ends adjusting a photo, also when the server is asked first', async () => {
    const data = copied([createPhoto({ id: 'a', content: content('p') })]);
    const { store, clipboard } = open([createPhoto({ id: 'b', content: content('q') })]);
    store.adjustPhoto('b');
    clipboard.paste(event(data).event);
    expect(store.adjusting).toBeNull();
    await vi.waitFor(() => expect(store.doc.items).toHaveLength(2));
  });

  test('adds nothing during a drag, or once the design is closed', async () => {
    const data = copied([createPhoto({ id: 'a', content: content('p') })]);
    const { store, clipboard } = open([]);
    store.live = { kind: 'move', x: 0, y: 0, w: 1, h: 1, rotation: 0, pointer: { x: 0, y: 0 } };
    expect(clipboard.paste(event(data).event)).toBe(true);
    store.live = null;
    clipboard.paste(event(data).event);
    clipboard.close();
    await new Promise((resolve) => setTimeout(resolve));
    expect(store.doc.items).toEqual([]);
  });

  test('drops what is deleted while the paste waits', async () => {
    const data = copied([
      createPhoto({ id: 'a', content: content('p') }),
      createPhoto({ id: 'b', content: content('q') })
    ]);
    let gone = false;
    const { store, clipboard, report } = open([], {
      untilFree: async () => {
        gone = true;
      },
      isGone: () => gone
    });
    clipboard.paste(event(data).event);
    await vi.waitFor(() =>
      expect(report).toHaveBeenCalledWith('2 photos were not pasted, because they were deleted.')
    );
    expect(store.doc.items).toEqual([]);
  });

  test('leaves alone a clipboard without items, and a field', () => {
    const { clipboard } = open([]);
    expect(clipboard.paste(event({ 'text/plain': 'hi' }).event)).toBe(false);
    const data = copied([createShape()]);
    expect(clipboard.paste(event(data, field).event)).toBe(false);
  });

  test.each(['not json', '{"version":1,"copy":"c","design":"one","items":[{"kind":"shape"}]}'])(
    'refuses what is not items: %s',
    (text) => {
      const { store, clipboard, report } = open([]);
      expect(clipboard.paste(event({ [ITEMS_TYPE]: text }).event)).toBe(true);
      expect(report).toHaveBeenCalledWith('What was copied could not be pasted.');
      expect(store.doc.items).toEqual([]);
    }
  );
});

test('duplicate repeats the offset that the last copy was moved to', () => {
  const { store } = open([createShape({ id: 'a', x: 100, y: 100 })]);
  store.selection = ['a'];
  duplicateSelection(store);
  expect(places(store)[1]).toEqual([124, 124]);
  const [copy] = store.selection;
  store.commit('Move', (doc) => ({
    ...doc,
    items: doc.items.map((item) => (item.id === copy ? { ...item, x: 300, y: 100 } : item))
  }));
  duplicateSelection(store);
  expect(places(store)[2]).toEqual([500, 100]);
  // Another selection starts again.
  store.selection = ['a'];
  duplicateSelection(store);
  expect(selected(store)[0]).toMatchObject({ x: 124, y: 124 });
});

test('duplicate measures from the same copy after the order has changed', () => {
  const { store } = open([
    createShape({ id: 'a', x: 100, y: 100 }),
    createShape({ id: 'b', x: 400, y: 100 })
  ]);
  store.selection = ['a', 'b'];
  duplicateSelection(store);
  const [, d] = store.selection;
  store.commit('Order', (doc) => reorderItems(doc, [d!], 'back'));
  duplicateSelection(store);
  expect(selected(store).map(({ x, y }) => [x, y])).toEqual(
    expect.arrayContaining([
      [148, 148],
      [448, 148]
    ])
  );
});

test('duplicate does not land on its original', () => {
  const { store } = open([createShape({ id: 'a', x: 100, y: 100 })]);
  store.selection = ['a'];
  duplicateSelection(store);
  store.commit('Move', (doc) => moveItems(doc, store.selection, -24, -24));
  duplicateSelection(store);
  expect(selected(store)[0]).toMatchObject({ x: 124, y: 124 });
});
