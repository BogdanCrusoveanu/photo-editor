// What a lock is for: whatever moves the other items, a locked one stays. One test for each way.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import { resizeItem, updateItems } from '#lib/doc/ops.ts';
import { parseDoc } from '#lib/doc/schema.ts';
import type { Item, Lock } from '#lib/doc/types.ts';
import { commands, lockChoices, type Shell } from './commands.ts';
import { StageController } from './render/StageController.ts';
import { installFakeDom } from './render/testStage.ts';
import { EditorStore } from './store.svelte.ts';

const content = { assetId: 'x', fit: 'cover', zoom: 1, panX: 0, panY: 0 } as const;
const noShell = {} as Shell;

/** A locked photo and a free shape beside it, both selected, on a canvas of the size of the design. */
function setup(lock: Lock, more: Partial<Pick<Item, 'groupId'>> = {}) {
  const { window, container } = installFakeDom();
  const items = [
    createPhoto({ id: 'photo', x: 700, y: 300, w: 200, h: 200, content, lock, ...more }),
    createShape({ id: 'free', x: 300, y: 300, w: 200, h: 200, ...more })
  ];
  const store = new EditorStore(createDoc({ width: 1000, height: 1000, items }));
  store.selection = ['photo', 'free'];
  const controller = new StageController(container, {
    store,
    onview: (view) => (store.view = view),
    urlOf: () => ''
  });
  close = () => controller.destroy();
  const sync = () => {
    controller.setDoc(store.doc);
    controller.refreshSelection();
  };
  controller.setSize(1000, 1000);
  sync();
  controller.zoomTo(1);
  const send = (type: 'down' | 'move' | 'up', pointerType: string, id: number, x: number) => {
    const event = new Event(`pointer${type}`, { cancelable: true });
    const at = { pointerId: id, pointerType, button: 0, clientX: x, clientY: 300 };
    for (const [key, value] of Object.entries({ ...at, timeStamp: performance.now() })) {
      Object.defineProperty(event, key, { value });
    }
    (type === 'down' ? container : window).dispatchEvent(event);
    sync();
    vi.advanceTimersByTime(20);
  };
  return {
    store,
    /** The locked photo is the very same, and the free shape is not. */
    expectOnlyFreeMoved: () => {
      expect(store.doc.items[0]).toBe(items[0]);
      const { x, y, w, h, rotation } = store.doc.items[1]!;
      expect({ x, y, w, h, rotation }).not.toEqual({ x: 300, y: 300, w: 200, h: 200, rotation: 0 });
      expect(store.canUndo).toBe(true);
    },
    drag: (from: number, to: number) => {
      send('down', 'mouse', 9, from);
      send('move', 'mouse', 9, (from + to) / 2);
      send('move', 'mouse', 9, to);
      send('up', 'mouse', 9, to);
    },
    pinch: () => {
      send('down', 'touch', 1, 260);
      send('down', 'touch', 2, 340);
      send('move', 'touch', 1, 220);
      send('move', 'touch', 2, 380);
      send('up', 'touch', 1, 220);
      send('up', 'touch', 2, 380);
    }
  };
}

let close = () => {};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
  close();
  close = () => {};
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each<[Lock]>([['position'], ['all']])(
  'a photo with the lock %s stays, and the free item moves',
  (lock) => {
    test('by drag', () => {
      const { drag, expectOnlyFreeMoved } = setup(lock);
      drag(300, 360);
      expectOnlyFreeMoved();
    });

    test('by arrow keys', () => {
      const { store, expectOnlyFreeMoved } = setup(lock);
      commands.nudgeRight.run(store, noShell);
      commands.nudgeDownFar.run(store, noShell);
      expectOnlyFreeMoved();
    });

    test('by pinch', () => {
      const { pinch, expectOnlyFreeMoved } = setup(lock);
      pinch();
      expectOnlyFreeMoved();
    });

    test('by group move', () => {
      const { drag, expectOnlyFreeMoved } = setup(lock, { groupId: 'g' });
      drag(300, 360);
      expectOnlyFreeMoved();
    });

    // The controls for these two come with stories 054 and 056. This is the edit that they make.
    test('by align', () => {
      const { store, expectOnlyFreeMoved } = setup(lock);
      store.commit('Align left', (doc) =>
        updateItems(doc, store.selection, (item) => ({ x: item.w / 2 }))
      );
      expectOnlyFreeMoved();
    });

    test('by number fields', () => {
      const { store, expectOnlyFreeMoved } = setup(lock);
      store.commit('Change position', (doc) =>
        updateItems(doc, store.selection, { x: 10, y: 20, rotation: 30 })
      );
      for (const id of store.selection) {
        store.commit('Change size', (doc) => resizeItem(doc, id, { w: 50, h: 60 }));
      }
      expectOnlyFreeMoved();
    });
  }
);

describe('locking', () => {
  const locks = (store: EditorStore) => store.doc.items.map((item) => item.lock);

  test('is one undo step each time, and the button unlocks once nothing is free', () => {
    const { store } = setup('all');
    commands.toggleLock.run(store);
    expect(locks(store)).toEqual(['all', 'position']);
    expect(store.undoLabel).toBe('Lock');
    commands.toggleLock.run(store);
    expect(locks(store)).toEqual(['none', 'none']);
    expect(store.undoLabel).toBe('Unlock');
    store.undo();
    store.undo();
    expect(locks(store)).toEqual(['all', 'none']);
    expect(store.canUndo).toBe(false);
  });

  test('is saved with the design', () => {
    const { store } = setup('all');
    commands.toggleLock.run(store);
    expect(parseDoc(JSON.parse(JSON.stringify(store.doc)))).toEqual(store.doc);
  });

  test('has a menu that shows and sets the lock', () => {
    const { store } = setup('position');
    const menu = () => lockChoices(store, store.selection);
    // The two differ.
    expect(menu().value).toBeNull();
    for (const { value } of menu().choices) {
      menu().onchoose(value);
      expect(menu().value).toBe(value);
      expect(locks(store)).toEqual([value, value]);
    }
  });

  test('ends for all items at once, also for hidden ones and what is not selected', () => {
    const { store } = setup('all');
    store.commit('Hide', (doc) => ({
      ...doc,
      items: doc.items.map((item) => ({ ...item, visible: false }))
    }));
    store.selection = [];
    expect(commands.toggleLock.isEnabled(store)).toBe(false);
    expect(commands.unlockAll.isEnabled(store)).toBe(true);
    commands.unlockAll.run(store);
    expect(locks(store)).toEqual(['none', 'none']);
    expect(commands.unlockAll.isEnabled(store)).toBe(false);
  });
});
