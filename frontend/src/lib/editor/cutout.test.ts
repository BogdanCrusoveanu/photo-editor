import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '#lib/api/client.ts';
import type { Asset } from '#lib/api/generated/Asset.ts';
import { createDoc, createPhoto } from '#lib/doc/create.ts';
import { moveItems, removeItems, setLock } from '#lib/doc/ops.ts';
import { replacePhoto } from '#lib/doc/photos.ts';
import type { Lock, PhotoItem } from '#lib/doc/types.ts';
import type { NewCutout } from '#lib/library/cutouts.ts';
import { commands, cutoutCommands, type Shell } from './commands.ts';
import { PhotoCutouts } from './cutout.svelte.ts';
import { handOver, takeEdited } from './editPhoto.ts';
import { EditorStore } from './store.svelte.ts';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve));
const notFound = () => new ApiError(404, 'NOT_FOUND', 'Not found.');
const busy = () => new ApiError(429, 'CUTOUT_BUSY', 'Too busy.');

const photo = (id: string, lock: Lock = 'none') => ({
  ...createPhoto({ id, x: 300, y: 200, w: 200, h: 100, rotation: 30 }),
  lock,
  content: { assetId: 'beach', fit: 'cover' as const, zoom: 2, panX: 0.5, panY: -0.25 }
});

/** A server with the photo `beach`. Each cutout waits for `answer`. */
function setup(items: PhotoItem[] = [photo('p')]) {
  const store = new EditorStore(createDoc({ width: 1000, height: 1000, items }));
  store.selection = [items[0]!.id];
  const assets = new Map([['beach', { id: 'beach', kind: 'upload', name: 'Beach' } as Asset]]);
  const waiting: { signal: AbortSignal; resolve(png: Blob): void; reject(error: Error): void }[] =
    [];
  const saved: NewCutout[] = [];
  const reports: { message: string; again?: () => void }[] = [];
  const save = vi.fn(async (cutout: NewCutout) => {
    saved.push(cutout);
    const { name, sourceAssetId } = cutout;
    const asset = { id: `cut${saved.length}`, kind: 'cutout', name, sourceAssetId } as Asset;
    assets.set(asset.id, asset);
    return asset;
  });
  let free = Promise.resolve();
  const cutouts = new PhotoCutouts(store, {
    untilFree: () => free,
    report: (message, action) => reports.push({ message, again: action?.run }),
    steps: {
      asset: async (id) => {
        const asset = assets.get(id);
        if (!asset) throw notFound();
        return asset;
      },
      available: async () => true,
      cut: (_, signal) =>
        new Promise((resolve, reject) => waiting.push({ signal, resolve, reject })),
      save,
      image: async (id) => ({ id }) as unknown as HTMLImageElement
    }
  });
  const answer = async (error?: Error) => {
    const next = waiting.at(-1)!;
    if (error) next.reject(error);
    else next.resolve(new Blob(['png']));
    await settled();
  };
  const start = async (id = 'p') => {
    void cutouts.remove(id);
    await settled();
  };
  const shown = () => store.doc.items.map((item) => (item as PhotoItem).content?.assetId);
  const hold = () => {
    let release = () => {};
    free = new Promise((resolve) => (release = resolve));
    return () => release();
  };
  return { store, cutouts, assets, waiting, saved, save, reports, answer, start, shown, hold };
}

describe('removing a background', () => {
  test('swaps the photo and nothing else, as one undo step', async () => {
    const { store, cutouts, saved, reports, answer, start, shown } = setup();
    const before = store.doc;
    await start();
    expect(store.doc).toBe(before);
    expect(cutouts.isWorking('p')).toBe(true);
    expect(cutouts.working).toEqual([{ itemId: 'p', name: before.items[0]!.name, x: 300, y: 200 }]);

    await answer();
    const old = before.items[0] as PhotoItem;
    expect(store.doc.items).toEqual([{ ...old, content: { ...old.content, assetId: 'cut1' } }]);
    expect(saved).toMatchObject([{ name: 'Beach cutout', sourceAssetId: 'beach' }]);
    expect(cutouts.imageOf('cut1')).toEqual({ id: 'cut1' });
    expect(cutouts.isWorking('p')).toBe(false);
    expect(reports.map(({ message }) => message)).toEqual(['Background removed']);

    expect(store.undoLabel).toBe('Remove background');
    store.undo();
    expect(store.doc).toBe(before);
    expect(store.canUndo).toBe(false);
    store.redo();
    expect(shown()).toEqual(['cut1']);
  });

  test('the photo can be moved meanwhile, and a second try reuses the first result', async () => {
    const { store, waiting, saved, answer, start, shown } = setup();
    await start();
    store.commit('Move', (doc) => moveItems(doc, ['p'], 50, 0));
    await answer();
    expect(store.doc.items[0]).toMatchObject({ x: 350, content: { assetId: 'cut1' } });
    store.undo();
    await start();
    expect(shown()).toEqual(['cut1']);
    expect([waiting.length, saved.length]).toEqual([1, 1]);
  });

  test('a result that was deleted since is made again', async () => {
    const { store, assets, answer, start, shown } = setup();
    await start();
    await answer();
    store.undo();
    assets.delete('cut1');
    await start();
    await answer();
    expect(shown()).toEqual(['cut2']);
  });

  test('two items with the same photo share one request', async () => {
    const { waiting, saved, answer, start, shown } = setup([photo('p'), photo('q')]);
    await start('p');
    await start('q');
    await answer();
    expect(shown()).toEqual(['cut1', 'cut1']);
    expect([waiting.length, saved.length]).toEqual([1, 1]);
  });

  test.each([
    ['deleted', (store: EditorStore) => store.commit('x', (doc) => removeItems(doc, ['p']))],
    ['replaced', (store: EditorStore) => store.commit('x', (doc) => replacePhoto(doc, 'p', 'new'))],
    ['locked', (store: EditorStore) => store.commit('x', (doc) => setLock(doc, ['p'], 'all'))]
  ])('drops the result for a photo that was %s', async (_, change) => {
    const { store, reports, saved, waiting, answer, start } = setup();
    await start();
    change(store);
    const { doc } = store;
    await answer();
    expect(store.doc).toBe(doc);
    expect(store.undoLabel).toBe('x');
    expect(reports).toEqual([]);
    // Not saved for nothing, and there at once for another try.
    expect(saved).toEqual([]);
    store.undo();
    await start();
    expect([saved.length, waiting.length]).toEqual([1, 1]);
  });

  test('waits for a drag to end', async () => {
    const { store, answer, start, shown, hold } = setup();
    const release = hold();
    store.begin('Move');
    await start();
    await answer();
    expect(shown()).toEqual(['beach']);
    store.end('Move');
    release();
    await settled();
    expect(shown()).toEqual(['cut1']);
  });

  test('works with a locked position, and not with everything locked', async () => {
    const some = setup([photo('p', 'position')]);
    expect(commands.removeBackground.isEnabled(some.store)).toBe(true);
    await some.start();
    await some.answer();
    expect(some.shown()).toEqual(['cut1']);

    const all = setup([photo('p', 'all')]);
    for (const id of ['removeBackground', 'restoreBackground', 'editCutout'] as const) {
      expect(commands[id].isEnabled(all.store)).toBe(false);
    }
    await all.start();
    expect(all.waiting).toEqual([]);
  });

  test('can be stopped, unless another photo needs the same result', async () => {
    const { cutouts, waiting, answer, start, shown } = setup([photo('p'), photo('q')]);
    await start('p');
    await start('q');
    cutouts.cancel('p');
    expect(waiting[0]!.signal.aborted).toBe(false);
    await answer();
    expect(shown()).toEqual(['beach', 'cut1']);

    const alone = setup();
    await alone.start();
    alone.cutouts.cancel('p');
    expect(alone.waiting[0]!.signal.aborted).toBe(true);
    await alone.answer();
    expect(alone.shown()).toEqual(['beach']);
    expect(alone.saved).toEqual([]);
  });

  test('a failure is explained and can be tried again', async () => {
    const { reports, answer, start, shown, waiting } = setup();
    await start();
    await answer(busy());
    expect(reports[0]!.message).toBe('The background was not removed. Too busy.');
    expect(shown()).toEqual(['beach']);
    reports[0]!.again!();
    await settled();
    await answer();
    expect(shown()).toEqual(['cut1']);
    expect(waiting).toHaveLength(2);
  });

  test('a failed upload does not ask for the cutout again', async () => {
    const { save, reports, answer, start, shown, waiting } = setup();
    save.mockRejectedValueOnce(new ApiError(0, 'OFFLINE', 'Offline.'));
    await start();
    await answer();
    expect(shown()).toEqual(['beach']);
    reports[0]!.again!();
    await settled();
    expect(shown()).toEqual(['cut1']);
    expect(waiting).toHaveLength(1);
  });

  test('stops for a photo that was deleted for good', async () => {
    const { cutouts, waiting, reports, saved, answer, start } = setup();
    await start();
    cutouts.forget('beach');
    expect(waiting[0]!.signal.aborted).toBe(true);
    expect(cutouts.isWorking('p')).toBe(false);
    await answer();
    expect([saved, reports]).toEqual([[], []]);
  });

  test('a photo that turns out to be a cutout is left alone', async () => {
    const { cutouts, assets, waiting, reports, start } = setup();
    assets.set('beach', { ...assets.get('beach')!, kind: 'cutout' });
    await start();
    expect(waiting).toEqual([]);
    expect(reports.map(({ message }) => message)).toEqual([
      'The background of this photo is removed already.'
    ]);
    expect(cutouts.isCutout('beach')).toBe(true);
  });

  test('nothing happens after the design is closed', async () => {
    const { cutouts, waiting, reports, answer, start, shown } = setup();
    await start();
    cutouts.close();
    expect(waiting[0]!.signal.aborted).toBe(true);
    await answer();
    expect(shown()).toEqual(['beach']);
    expect(reports).toEqual([]);
  });
});

describe('restoring a background', () => {
  test('goes back to the original in one step, in the same place', async () => {
    const { store, cutouts, answer, start } = setup();
    const before = store.doc;
    await start();
    await answer();
    await cutouts.restore('p');
    expect(store.doc.items).toEqual(before.items);
    expect(store.undoLabel).toBe('Restore background');
  });

  test('a second press while it is under way does nothing', async () => {
    const { cutouts, reports, answer, start, shown } = setup();
    await start();
    await answer();
    const first = cutouts.restore('p');
    expect(cutouts.isWorking('p')).toBe(true);
    await Promise.all([first, cutouts.restore('p')]);
    expect(cutouts.isWorking('p')).toBe(false);
    expect(shown()).toEqual(['beach']);
    expect(reports.map(({ message }) => message)).toEqual([
      'Background removed',
      'Background restored'
    ]);
  });

  test('a cutout made from another cutout has no background to restore', async () => {
    const { cutouts, assets } = setup();
    assets.set('one', { id: 'one', kind: 'cutout', sourceAssetId: null } as Asset);
    assets.set('two', { id: 'two', kind: 'cutout', sourceAssetId: 'one' } as Asset);
    await cutouts.learn('two');
    expect(cutouts.isKnown('two')).toBe(true);
    expect(cutouts.hasOriginal('two')).toBe(false);
  });

  test('an original that was deleted elsewhere is not put into the design', async () => {
    const { cutouts, assets, reports, answer, start, shown } = setup();
    await start();
    await answer();
    assets.delete('beach');
    await cutouts.restore('p');
    expect(shown()).toEqual(['cut1']);
    expect(reports.at(-1)!.message).toContain('The original photo was deleted');
    expect(cutouts.hasOriginal('cut1')).toBe(false);
  });
});

test('what is offered depends on the photo and the server', async () => {
  const { store, cutouts, answer, start } = setup();
  const shell = { cutouts } as unknown as Shell;
  await cutouts.learn('beach');
  expect(cutoutCommands(store, shell)).toEqual(['removeBackground', 'editCutout']);
  await start();
  await answer();
  expect(cutoutCommands(store, shell)).toEqual(['restoreBackground', 'editCutout']);
  cutouts.forget('beach');
  expect(cutoutCommands(store, shell)).toEqual(['editCutout']);
  store.undo();
  cutouts.available = false;
  expect(cutoutCommands(store, shell)).toEqual(['editCutout']);
  store.selection = [];
  expect(cutoutCommands(store, shell)).toEqual([]);
});

describe('coming back from the PNG creator', () => {
  const to = { id: 'edited', kind: 'cutout', sourceAssetId: 'beach' } as Asset;
  afterEach(() => void takeEdited(''));

  test('the photo is swapped in one step and selected', async () => {
    const { store, cutouts } = setup();
    const old = store.doc.items[0] as PhotoItem;
    store.selection = [];
    cutouts.apply({ designId: 'd', itemId: 'p', from: 'beach', to });
    expect(store.doc.items).toEqual([{ ...old, content: { ...old.content, assetId: 'edited' } }]);
    expect(store.selection).toEqual(['p']);
    expect(store.undoLabel).toBe('Edit cutout');
    await settled();
    expect(cutouts.hasOriginal('edited')).toBe(true);
  });

  test('a photo that changed in between stays, with a message', () => {
    const { store, cutouts, reports } = setup();
    const { doc } = store;
    cutouts.apply({ designId: 'd', itemId: 'p', from: 'other', to });
    expect(store.doc).toBe(doc);
    expect(reports).toHaveLength(1);
  });

  test('it is handed over once, and only to its design', () => {
    const edited = { designId: 'd', itemId: 'p', from: 'beach', to };
    handOver(edited);
    expect(takeEdited('d')).toBe(edited);
    expect(takeEdited('d')).toBeNull();
    handOver(edited);
    expect(takeEdited('other')).toBeNull();
    expect(takeEdited('d')).toBeNull();
  });
});
