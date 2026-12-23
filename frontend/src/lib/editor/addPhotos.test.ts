import { describe, expect, test, vi } from 'vitest';
import { ApiError } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import { moveItems } from '#lib/doc/ops.ts';
import type { DesignDoc, Item, PhotoItem } from '#lib/doc/types.ts';
import { UploadQueue } from '#lib/intake/upload.svelte.ts';
import { PhotoAdder, type PhotoAdderOptions } from './addPhotos.svelte.ts';
import { EditorStore } from './store.svelte.ts';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve));

const file = (name: string, type = 'image/png') => new File(['x'], name, { type });
const files = (...names: string[]) => names.map((name) => file(name));

/** A server that answers when it is told to. A photo `a.png` gets the id `a`. */
function setup(items: Item[] = [], options: Parameters<typeof createDoc>[0] = {}) {
  const store = new EditorStore(createDoc({ width: 1000, height: 1000, items, ...options }));
  const calls = new Map<string, { resolve(asset: Asset): void; reject(error: Error): void }>();
  const sent: string[] = [];
  const reports: { message: string; retry?: () => void }[] = [];
  const onuploaded = vi.fn<PhotoAdderOptions['onuploaded']>();
  const adder = new PhotoAdder(store, {
    middle: () => ({ x: 500, y: 500 }),
    onuploaded,
    report: (message, action) => reports.push({ message, retry: action?.run }),
    queue: (onsettled) =>
      new UploadQueue(onsettled, ({ name }) => {
        sent.push(name);
        return new Promise((resolve, reject) => calls.set(name, { resolve, reject }));
      }),
    // Every photo is 400 × 200, and one with "broken" in its name is none.
    open: async ({ name }) =>
      name.includes('broken')
        ? null
        : ({ name, naturalWidth: 400, naturalHeight: 200 } as unknown as HTMLImageElement)
  });
  const arrive = async (...names: string[]) => {
    for (const name of names) {
      const id = name.split('.')[0]!;
      calls.get(name)!.resolve({ id, name: id, width: 400, height: 200 } as Asset);
    }
    await settled();
  };
  const fail = async (name: string, error: ApiError) => {
    calls.get(name)!.reject(error);
    await settled();
  };
  return { store, adder, sent, reports, onuploaded, arrive, fail };
}

const photos = (doc: DesignDoc) =>
  doc.items.map((item) => (item as PhotoItem).content?.assetId ?? 'empty');
const empty = (id: string) => createPhoto({ id, x: 200, y: 200, w: 200, h: 200 });

describe('adding files', () => {
  test('a pasted photo fills an empty circle, and the next one is on top and smaller', async () => {
    const { store, adder, arrive } = setup([], { shape: { kind: 'ellipse' } });
    void adder.addFiles(files('a.png'));
    await settled();
    await arrive('a.png');
    void adder.addFiles(files('b.png'));
    await settled();
    await arrive('b.png');
    expect(photos(store.doc)).toEqual(['a', 'b']);
    expect(store.doc.items[0]).toMatchObject({ name: 'a', w: 1000, h: 1000 });
    expect(store.doc.items[1]).toMatchObject({ x: 500, y: 500, w: 400, h: 200 });
    expect(store.selection).toEqual([store.doc.items[1]!.id]);
  });

  test('it shows at once, and is in the document only when it is uploaded', async () => {
    const { store, adder, arrive } = setup();
    const before = store.doc;
    void adder.addFiles(files('a.png'));
    await settled();
    expect(store.doc).toBe(before);
    expect(adder.busy).toBe(true);
    const { doc, arriving } = adder.shown;
    expect(doc.items[0]).toMatchObject({ w: 1000, h: 1000 });
    expect(adder.imageOf(photos(doc)[0]!)).toMatchObject({ name: 'a.png' });
    expect(arriving).toMatchObject([{ name: 'a.png', x: 500, y: 500 }]);
    expect(adder.progressOf(arriving[0]!.id)).toBe(0);

    await arrive('a.png');
    expect(photos(store.doc)).toEqual(['a']);
    expect(adder.busy).toBe(false);
    expect(adder.shown).toEqual({ doc: store.doc, arriving: [] });
    expect(adder.shown.doc).toBe(store.doc);
    // From the file, and no longer under the name it had before.
    expect(adder.imageOf('a')).toMatchObject({ name: 'a.png' });
    expect(adder.imageOf(photos(doc)[0]!)).toBeNull();
  });

  test('of five files, one of them broken, four appear and one message explains the fifth', async () => {
    const { store, adder, sent, reports, arrive } = setup([createShape({ id: 's' })]);
    void adder.addFiles(files('a.png', 'b.png', 'broken.png', 'c.png', 'd.png'));
    await settled();
    expect(reports.map(({ message }) => message)).toEqual([
      '“broken.png” was not added. This file is damaged or not a photo. Choose another one.'
    ]);
    await arrive('c.png', 'a.png');
    expect(adder.shown.arriving.map(({ id }) => adder.progressOf(id))).toEqual([null, 0, null, 0]);
    await arrive('d.png', 'b.png');
    expect(sent).toEqual(['a.png', 'b.png', 'c.png', 'd.png']);
    expect(photos(store.doc)).toEqual(['empty', 'a', 'b', 'c', 'd']);
    expect(store.doc.items.slice(1).map((item) => item.x)).toEqual([500, 524, 548, 572]);
    expect(store.selection).toEqual(store.doc.items.slice(1).map((item) => item.id));
    expect(reports).toHaveLength(1);
  });

  test('one undo removes all of them, and redo needs no upload', async () => {
    const { store, adder, sent, arrive } = setup([createShape({ id: 's' })]);
    void adder.addFiles(files('a.png', 'b.png'));
    await settled();
    await arrive('a.png', 'b.png');
    const after = store.doc;
    expect(store.undoLabel).toBe('Add photos');
    store.undo();
    expect(photos(store.doc)).toEqual(['empty']);
    expect(store.canUndo).toBe(false);
    store.redo();
    expect(store.doc).toBe(after);
    expect(sent).toHaveLength(2);
  });

  test('a photo that is added while the first is uploaded does not fill the design too', async () => {
    const { store, adder, arrive } = setup();
    void adder.addFiles(files('a.png'));
    void adder.addFiles(files('b.png'));
    await settled();
    await arrive('b.png');
    await arrive('a.png');
    expect(photos(store.doc)).toEqual(['a', 'b']);
    expect(store.doc.items.map((item) => item.w)).toEqual([1000, 400]);
  });

  test('a drag is not interrupted', async () => {
    const { store, adder, arrive } = setup([createShape({ id: 's' })]);
    void adder.addFiles(files('a.png'));
    await settled();
    store.begin();
    store.preview((doc) => moveItems(doc, ['s'], 5, 0));
    await arrive('a.png');
    expect(store.isChanging).toBe(true);
    expect(store.doc.items).toHaveLength(1);
    store.end('Move');
    adder.release();
    await settled();
    expect(photos(store.doc)).toEqual(['empty', 'a']);
    expect(store.undoLabel).toBe('Add photo');
  });

  test('a failed upload can be tried again, where it was to go', async () => {
    const { store, adder, reports, arrive, fail } = setup([createShape({ id: 's' })]);
    const at = adder.targetAt({ x: 300, y: 700 });
    void adder.addFiles(files('a.png', 'b.png', 'c.png'), at);
    await settled();
    await fail('b.png', new ApiError(500, 'INTERNAL', 'No.'));
    expect(adder.shown.arriving.map(({ name }) => name)).toEqual(['a.png', 'c.png']);
    await fail('c.png', new ApiError(500, 'INTERNAL', 'No.'));
    await arrive('a.png');
    expect(photos(store.doc)).toEqual(['empty', 'a']);
    expect(reports.map(({ message }) => message)).toEqual(['2 photos were not added. No.']);

    reports[0]!.retry!();
    await settled();
    await arrive('b.png', 'c.png');
    expect(photos(store.doc)).toEqual(['empty', 'a', 'b', 'c']);
    expect(store.doc.items[2]).toMatchObject({ x: 300, y: 700 });
  });

  test('what the server would refuse again has no button', async () => {
    const { adder, reports, fail } = setup();
    void adder.addFiles(files('a.png'));
    await settled();
    await fail('a.png', new ApiError(413, 'IMAGE_TOO_LARGE', 'Too many pixels.'));
    expect(reports).toEqual([
      { message: '“a.png” was not added. Too many pixels.', retry: undefined }
    ]);
    expect(adder.busy).toBe(false);
  });

  test('a cancelled photo goes without a word, and the others are added', async () => {
    const { store, adder, reports, arrive } = setup();
    void adder.addFiles(files('a.png', 'b.png'));
    await settled();
    adder.cancel(adder.shown.arriving[0]!.id);
    await settled();
    // The one that is left is now the first.
    expect(adder.shown.doc.items.map((item) => item.w)).toEqual([1000]);
    await arrive('b.png');
    expect(photos(store.doc)).toEqual(['b']);
    expect(reports).toEqual([]);
  });

  test('nothing is added after giving up, but the library hears of what arrived', async () => {
    const { store, adder, onuploaded, sent, arrive } = setup();
    void adder.addFiles(files('a.png', 'b.png'));
    await settled();
    await arrive('a.png');
    adder.cancelAll();
    expect(adder.busy).toBe(false);
    await settled();
    expect(store.doc.items).toEqual([]);
    expect(onuploaded).toHaveBeenCalledTimes(1);

    void adder.addFiles(files('c.png'));
    adder.cancelAll();
    await settled();
    expect(sent).toEqual(['a.png', 'b.png']);
  });
});

describe('when the photo that was to fill the design does not come', () => {
  const widths = (doc: DesignDoc) => doc.items.map((item) => item.w);

  test('because it is broken, the next one fills it', async () => {
    const { store, adder, arrive } = setup();
    void adder.addFiles(files('broken.png'));
    void adder.addFiles(files('a.png'));
    await settled();
    expect(widths(adder.shown.doc)).toEqual([1000]);
    void adder.addFiles(files('b.png'));
    await settled();
    await arrive('a.png', 'b.png');
    expect(photos(store.doc)).toEqual(['a', 'b']);
    expect(widths(store.doc)).toEqual([1000, 400]);
  });

  test('because it failed or was cancelled, the next one that is still on its way does', async () => {
    const { store, adder, arrive, fail } = setup();
    for (const name of ['a.png', 'b.png', 'c.png']) void adder.addFiles(files(name));
    await settled();
    expect(widths(adder.shown.doc)).toEqual([1000, 400, 400]);
    await fail('a.png', new ApiError(500, 'INTERNAL', 'No.'));
    expect(widths(adder.shown.doc)).toEqual([1000, 400]);
    adder.cancel(adder.shown.arriving[0]!.id);
    await settled();
    expect(widths(adder.shown.doc)).toEqual([1000]);
    await arrive('c.png');
    expect(photos(store.doc)).toEqual(['c']);
    expect(widths(store.doc)).toEqual([1000]);
  });

  test('but there is something else by then, it stays free', async () => {
    const { store, adder, arrive, fail } = setup();
    for (const name of ['a.png', 'b.png', 'c.png']) void adder.addFiles(files(name));
    await settled();
    await arrive('b.png');
    await fail('a.png', new ApiError(500, 'INTERNAL', 'No.'));
    await arrive('c.png');
    expect(photos(store.doc)).toEqual(['b', 'c']);
    expect(widths(store.doc)).toEqual([400, 400]);
  });
});

test('an image from a file is kept only while the design or undo can show it', async () => {
  const { store, adder, arrive } = setup([createShape({ id: 's' })]);
  const add = async (name: string) => {
    void adder.addFiles(files(`${name}.png`));
    await settled();
    await arrive(`${name}.png`);
  };
  await add('a');
  store.undo();
  expect(adder.imageOf('a')).not.toBeNull();
  // This takes the place of what redo had.
  await add('b');
  expect(adder.imageOf('a')).toBeNull();
  store.commit('Delete', (doc) => ({ ...doc, items: [] }));
  await add('c');
  expect(adder.imageOf('b')).not.toBeNull();
  expect(adder.imageOf('c')).not.toBeNull();

  // Nothing is kept of what was given up, and what is still on its way stays.
  void adder.addFiles(files('d.png', 'e.png'));
  await settled();
  await arrive('d.png');
  const [, waiting] = photos(adder.shown.doc).slice(-2);
  await add('f');
  expect(adder.imageOf(waiting!)).toMatchObject({ name: 'e.png' });
  adder.cancelAll();
  await settled();
  expect(adder.imageOf('d')).toBeNull();
  expect(adder.imageOf(waiting!)).toBeNull();
});

describe('a photo that was deleted for good', () => {
  test('is not added when the server still answered an upload with it', async () => {
    const { store, adder, reports, onuploaded, arrive } = setup();
    void adder.addFiles(files('a.png', 'b.png', 'c.png'));
    await settled();
    // One has arrived and waits for the others, one is still on its way.
    await arrive('a.png');
    adder.forget('a');
    adder.forget('b');
    await arrive('b.png', 'c.png');
    expect(photos(store.doc)).toEqual(['c']);
    expect(adder.imageOf('a')).toBeNull();
    expect(adder.imageOf('b')).toBeNull();
    expect(onuploaded.mock.calls.map(([{ id }]) => id)).toEqual(['a', 'c']);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.message).toContain('deleted in the meantime');
  });

  test('is not added from the library either', () => {
    const { store, adder, reports } = setup();
    adder.forget('a');
    adder.addAsset({ id: 'a', name: 'Beach', width: 400, height: 200 } as Asset);
    expect(store.doc.items).toEqual([]);
    expect(store.canUndo).toBe(false);
    expect(reports).toHaveLength(1);
  });
});

describe('where photos go', () => {
  test('one that is dropped on an empty frame fills it', async () => {
    const { store, adder, arrive } = setup([empty('f')]);
    void adder.addFiles(files('a.png', 'b.png'), adder.targetAt({ x: 200, y: 200 }));
    await settled();
    expect(adder.shown.arriving[0]).toMatchObject({ x: 200, y: 200 });
    await arrive('a.png', 'b.png');
    expect(photos(store.doc)).toEqual(['a', 'b']);
    expect(store.doc.items[0]).toMatchObject({ id: 'f', w: 200 });
    expect(store.selection).toEqual(store.doc.items.map((item) => item.id));
  });

  test('only a frame that is empty and in front takes one', () => {
    const cover = createShape({ id: 's', x: 200, y: 200 });
    const at = { x: 200, y: 200 };
    const frameOf = (items: Item[]) => {
      const target = setup(items).adder.targetAt(at);
      return target.kind === 'add' && target.frame;
    };
    expect(frameOf([empty('f')])).toBe('f');
    expect(frameOf([empty('f'), cover])).toBeNull();
    expect(frameOf([{ ...empty('f'), lock: 'position' }])).toBe('f');
    expect(frameOf([{ ...empty('f'), lock: 'all' }])).toBeNull();
  });

  test('a photo from the library is added at once', () => {
    const { store, adder } = setup();
    const asset = { id: 'a', name: 'Beach', width: 400, height: 200 } as Asset;
    adder.addAsset(asset);
    adder.addAsset(asset, adder.targetAt({ x: 100, y: 900 }));
    expect(store.doc.items.map(({ name, x, w }) => [name, x, w])).toEqual([
      ['Beach', 500, 1000],
      ['Beach', 100, 400]
    ]);
    expect(store.undoLabel).toBe('Add photo');
  });

  test('a replacement goes into the same frame, and leaves the selection alone', async () => {
    const old = createPhoto({ id: 'p', rotation: 30, lock: 'position' });
    old.content = { assetId: 'old', fit: 'cover', zoom: 4, panX: 1, panY: 1 };
    const { store, adder, arrive } = setup([old, createShape({ id: 's' })]);
    void adder.addFiles(files('a.png'), { kind: 'replace', id: 'p' });
    await settled();
    expect(adder.shown.doc.items[0]).toMatchObject({ id: 'p', rotation: 30 });
    store.selection = ['s'];
    await arrive('a.png');
    const content = { assetId: 'a', fit: 'cover', zoom: 1, panX: 0, panY: 0 };
    expect(store.doc.items[0]).toEqual({ ...old, content });
    expect(store.selection).toEqual(['s']);
    expect(store.undoLabel).toBe('Replace photo');
  });

  test('a replacement for a frame that was deleted or locked shows nowhere', async () => {
    const { store, adder, arrive } = setup([empty('p')]);
    void adder.addFiles(files('a.png'), { kind: 'replace', id: 'p' });
    await settled();
    expect(adder.shown.arriving).toHaveLength(1);
    store.commit('Lock', (doc) => ({
      ...doc,
      items: doc.items.map((item) => ({ ...item, lock: 'all' as const }))
    }));
    expect(adder.shown).toEqual({ doc: store.doc, arriving: [] });
    store.commit('Delete', (doc) => ({ ...doc, items: [] }));
    expect(adder.shown).toEqual({ doc: store.doc, arriving: [] });
    await arrive('a.png');
    expect(store.doc.items).toEqual([]);
    expect(store.undoLabel).toBe('Delete');
  });
});
