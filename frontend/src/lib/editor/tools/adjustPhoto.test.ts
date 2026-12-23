// From the mouse, the wheel and the fingers to the photo in its frame.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import { placeImage, rotatePoint, type Point } from '#lib/doc/geometry.ts';
import { withoutPhoto } from '#lib/doc/photos.ts';
import type { Item, PhotoItem } from '#lib/doc/types.ts';
import { commands } from '../commands.ts';
import { StageController } from '../render/StageController.ts';
import { installFakeDom } from '../render/testStage.ts';
import { EditorStore } from '../store.svelte.ts';

let close = () => {};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const SIZE = 400;
const image = { naturalWidth: SIZE, naturalHeight: SIZE } as HTMLImageElement;
const content = { assetId: 'x', fit: 'cover', zoom: 3, panX: 0, panY: 0 } as const;
const photo = (more: Partial<PhotoItem> = {}) =>
  createPhoto({ id: 'p', x: 300, y: 300, w: 200, h: 200, content, ...more });

/** A design of 1000 by 1000 on a canvas of the same size, not zoomed, with its corner at (0, 0). */
function setup(...items: Item[]) {
  const { window, container } = installFakeDom();
  const store = new EditorStore(createDoc({ width: 1000, height: 1000, items }));
  const menus: Point[] = [];
  const controller = new StageController(container, {
    store,
    onview: (view) => (store.view = view),
    onmenu: (at) => menus.push(at),
    urlOf: () => '',
    imageOf: (id) => (id === 'x' ? image : null)
  });
  close = () => controller.destroy();
  const sync = () => {
    controller.setDoc(store.doc);
    controller.refreshSelection();
  };
  controller.setSize(1000, 1000);
  sync();
  controller.setView({ zoom: 1, x: 0, y: 0 });

  const send = (target: EventTarget, type: string, x: number, y: number, more: object = {}) => {
    const event = new Event(type, { cancelable: true });
    const values = { timeStamp: performance.now(), clientX: x, clientY: y, button: 0, ...more };
    for (const [key, value] of Object.entries(values)) Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    sync();
  };
  const mouse = { pointerId: 1, pointerType: 'mouse' };
  const down = (x: number, y: number) => send(container, 'pointerdown', x, y, mouse);
  const move = (x: number, y: number) => send(window, 'pointermove', x, y, mouse);
  const up = (x: number, y: number) => send(window, 'pointerup', x, y, mouse);
  const click = (x: number, y: number) => {
    down(x, y);
    up(x, y);
  };
  const item = () => store.doc.items.find(({ id }) => id === 'p') as PhotoItem;
  return {
    store,
    menus,
    down,
    move,
    up,
    click,
    item,
    sync,
    drag: (from: Point, to: Point) => {
      down(from.x, from.y);
      move((from.x + to.x) / 2, (from.y + to.y) / 2);
      move(to.x, to.y);
      up(to.x, to.y);
    },
    doubleClick: (x: number, y: number) => {
      click(x, y);
      click(x, y);
      send(container, 'dblclick', x, y);
    },
    touch: (type: 'down' | 'move' | 'up', id: number, x: number, y: number) => {
      vi.advanceTimersByTime(20);
      const finger = { pointerId: id, pointerType: 'touch' };
      send(type === 'down' ? container : window, `pointer${type}`, x, y, finger);
    },
    wheel: (x: number, y: number, deltaY: number, ctrlKey = false) =>
      send(container, 'wheel', x, y, { deltaX: 0, deltaY, deltaMode: 0, ctrlKey }),
    /** What Safari says of two fingers on a trackpad. */
    safari: (type: 'start' | 'change' | 'end', scale: number) =>
      send(container, `gesture${type}`, 300, 300, { scale }),
    run: (id: 'adjustPhoto' | 'selectNone' | 'undo') => {
      commands[id].run(store);
      sync();
    },
    select: (...ids: string[]) => {
      store.selection = ids;
      sync();
    }
  };
}

/** Where the middle of the photo is on screen. */
function middle({ x, y, w, h, rotation, flipX, flipY, content }: PhotoItem): Point {
  const box = placeImage(w, h, SIZE, SIZE, content!);
  const dx = (box.x + box.w / 2 - w / 2) * (flipX ? -1 : 1);
  const dy = (box.y + box.h / 2 - h / 2) * (flipY ? -1 : 1);
  return rotatePoint({ x: x + dx, y: y + dy }, { x, y }, rotation);
}

describe('going in', () => {
  test('by a double click, a command or neither, as the lock allows', () => {
    const position = setup(photo({ lock: 'position' }));
    position.doubleClick(300, 300);
    expect(position.store.adjusting).toBe('p');
    position.drag({ x: 300, y: 300 }, { x: 320, y: 300 });
    expect(middle(position.item()).x).toBeCloseTo(320, 2);
    expect(position.item()).toMatchObject({ x: 300, y: 300, w: 200, h: 200 });
    close();

    const all = setup(photo({ lock: 'all' }));
    all.doubleClick(300, 300);
    expect(all.store.adjusting).toBeNull();
    // As the layers panel can select it.
    all.select('p');
    expect(commands.adjustPhoto.isEnabled(all.store)).toBe(false);
  });

  test('not for an empty frame or a shape', () => {
    const { store, doubleClick } = setup(
      photo({ content: null }),
      createShape({ id: 's', x: 700, y: 700, w: 100, h: 100 })
    );
    doubleClick(300, 300);
    doubleClick(700, 700);
    expect(store.adjusting).toBeNull();
  });
});

describe('a drag', () => {
  test.each(
    [0, 90, 180, -45].flatMap((rotation) =>
      [
        [false, false],
        [true, false],
        [false, true],
        [true, true]
      ].map(([flipX, flipY]) => ({ rotation, flipX, flipY }))
    )
  )('to the right moves the photo right on screen: %o', (turn) => {
    const { store, drag, item, run, select } = setup(photo(turn));
    select('p');
    run('adjustPhoto');
    drag({ x: 300, y: 300 }, { x: 350, y: 300 });
    expect(middle(item()).x).toBeCloseTo(350, 2);
    expect(middle(item()).y).toBeCloseTo(300, 2);
    expect(store.adjusting).toBe('p');
  });

  test('can begin on the part of the photo that the frame hides', () => {
    const { store, drag, item, run, select } = setup(photo());
    select('p');
    run('adjustPhoto');
    // The frame ends at 400, the photo at 600.
    drag({ x: 500, y: 300 }, { x: 520, y: 300 });
    expect(middle(item()).x).toBeCloseTo(320, 2);
    expect(store.adjusting).toBe('p');
  });

  test('past the end and back again brings the photo back', () => {
    const { down, move, up, item, run, select } = setup(photo());
    select('p');
    run('adjustPhoto');
    down(300, 300);
    move(5000, 300);
    expect(item().content!.panX).toBe(1);
    move(310, 300);
    up(310, 300);
    expect(middle(item()).x).toBeCloseTo(310, 2);
  });
});

describe('going out', () => {
  const adjusted = (...items: Item[]) => {
    const all = setup(...items, photo());
    all.select('p');
    all.run('adjustPhoto');
    return all;
  };

  test('with Enter, everything is one undo step', () => {
    const { store, drag, wheel, run, item } = adjusted();
    drag({ x: 300, y: 300 }, { x: 350, y: 300 });
    wheel(300, 300, -100);
    drag({ x: 300, y: 300 }, { x: 300, y: 280 });
    const after = item();
    run('adjustPhoto');
    expect(store.adjusting).toBeNull();
    expect(store.undoLabel).toBe('Adjust photo');
    run('undo');
    expect(item().content).toEqual(content);
    expect(store.canUndo).toBe(false);
    store.redo();
    expect(item()).toBe(after);
  });

  test('with Escape, there is no undo step, and the photo stays selected', () => {
    const { store, drag, run, item } = adjusted();
    const { doc } = store;
    drag({ x: 300, y: 300 }, { x: 350, y: 300 });
    expect(item().content).not.toEqual(content);
    run('selectNone');
    expect(store.doc).toBe(doc);
    expect([store.adjusting, store.canUndo]).toEqual([null, false]);
    expect(store.selection).toEqual(['p']);
    run('selectNone');
    expect(store.selection).toEqual([]);
  });

  test('with Escape in the middle of a drag, whose end then does nothing', () => {
    const { store, down, move, up, run } = adjusted();
    const { doc } = store;
    down(300, 300);
    move(350, 300);
    run('selectNone');
    move(400, 300);
    up(400, 300);
    expect(store.doc).toBe(doc);
    expect(store.canUndo).toBe(false);
  });

  test('by a click beside the frame, but not in it', () => {
    const { store, click, drag } = adjusted(createShape({ id: 's', x: 800, y: 800 }));
    drag({ x: 300, y: 300 }, { x: 350, y: 300 });
    click(390, 210);
    expect(store.adjusting).toBe('p');
    // Here the photo is, but not its frame.
    click(450, 300);
    expect(store.adjusting).toBeNull();
    expect(store.undoLabel).toBe('Adjust photo');
    // That click was for this alone: it selected nothing else.
    expect(store.selection).toEqual(['p']);
  });

  test('without a change leaves nothing to undo', () => {
    const { store, run } = adjusted();
    run('adjustPhoto');
    expect(store.canUndo).toBe(false);
  });

  test('when something else is selected, or the photo is deleted for good', () => {
    const other = adjusted(createShape({ id: 's' }));
    other.drag({ x: 300, y: 300 }, { x: 350, y: 300 });
    other.select('s');
    expect(other.store.adjusting).toBeNull();
    expect(other.store.undoLabel).toBe('Adjust photo');
    close();

    const gone = adjusted();
    gone.drag({ x: 300, y: 300 }, { x: 350, y: 300 });
    gone.store.rewrite((doc) => withoutPhoto(doc, 'x'));
    gone.sync();
    expect(gone.item().content).toBeNull();
    expect([gone.store.adjusting, gone.store.isChanging, gone.store.canUndo]).toEqual([
      null,
      false,
      false
    ]);
  });
});

describe('zooming', () => {
  test.each([false, true])('the wheel does it at the pointer, with Ctrl: %s', (ctrl) => {
    const { store, wheel, item, run, select } = setup(photo());
    const { view } = store;
    select('p');
    run('adjustPhoto');
    const share = () => {
      const box = placeImage(200, 200, SIZE, SIZE, item().content!);
      return (250 - 200 - box.x) / box.w;
    };
    const before = share();
    wheel(250, 300, -20, ctrl);
    expect(item().content!.zoom).toBeGreaterThan(3);
    expect(share()).toBeCloseTo(before, 4);
    for (let i = 0; i < 100; i++) wheel(250, 300, -100, ctrl);
    expect(item().content!.zoom).toBe(10);
    for (let i = 0; i < 100; i++) wheel(250, 300, 100, ctrl);
    expect(item().content!.zoom).toBe(1);
    expect(store.view).toEqual(view);
  });

  test('two fingers move and zoom the photo, and what one did before does not count', () => {
    const { store, touch, item, run, select } = setup(photo());
    select('p');
    run('adjustPhoto');
    touch('down', 1, 280, 300);
    touch('move', 1, 330, 300);
    expect(middle(item()).x).toBeCloseTo(350, 2);
    touch('down', 2, 380, 300);
    expect(item().content).toEqual(content);
    // From 50 px apart to 100, and the middle goes from 355 to 365.
    touch('move', 1, 315, 300);
    touch('move', 2, 415, 300);
    touch('up', 1, 315, 300);
    touch('up', 2, 415, 300);
    expect(item().content!.zoom).toBe(6);
    expect(middle(item()).x).toBeCloseTo(365 - (355 - 300) * 2, 1);
    expect(item()).toMatchObject({ x: 300, y: 300, w: 200, h: 200, rotation: 0 });
    expect(store.adjusting).toBe('p');
  });
});

test('fingers go in with a double tap and out with a tap beside the frame', () => {
  const { store, touch, menus } = setup(photo());
  const tap = (x: number, y: number) => {
    touch('down', 1, x, y);
    touch('up', 1, x, y);
  };
  tap(300, 300);
  tap(300, 300);
  expect(store.adjusting).toBe('p');
  touch('down', 1, 300, 300);
  vi.advanceTimersByTime(600);
  touch('up', 1, 300, 300);
  expect(menus).toEqual([]);
  expect(store.adjusting).toBe('p');
  tap(900, 900);
  expect(store.adjusting).toBeNull();
  expect(store.selection).toEqual(['p']);
});

test('the hand tool still moves the view', () => {
  const { store, touch, item, run, select } = setup(photo());
  select('p');
  run('adjustPhoto');
  store.tool = 'hand';
  touch('down', 1, 300, 300);
  touch('move', 1, 340, 300);
  touch('up', 1, 340, 300);
  expect(store.view.x).toBe(40);
  expect(item().content).toEqual(content);
  expect(store.adjusting).toBe('p');
});

test('how a finger starts decides what it moves, also when the tool changes on the way', () => {
  const { store, touch, item, run, select } = setup(photo());
  select('p');
  run('adjustPhoto');
  store.tool = 'hand';
  touch('down', 1, 300, 300);
  touch('move', 1, 340, 300);
  store.tool = 'select';
  touch('move', 1, 360, 300);
  touch('up', 1, 360, 300);
  expect(store.view.x).toBe(60);
  expect(item().content).toEqual(content);

  // The other way round. The design is 60 further to the right now.
  touch('down', 1, 360, 300);
  touch('move', 1, 380, 300);
  store.tool = 'hand';
  touch('move', 1, 390, 300);
  touch('up', 1, 390, 300);
  store.tool = 'select';
  expect(middle(item()).x).toBeCloseTo(330, 2);
  touch('down', 1, 360, 300);
  touch('move', 1, 380, 300);
  touch('up', 1, 380, 300);
  expect(middle(item()).x).toBeCloseTo(350, 2);
  expect(store.view.x).toBe(60);
});

test("Safari's pinch zooms the photo, and never the view when the user is done before it ends", () => {
  const { store, safari, item, run, select } = setup(photo());
  const { view } = store;
  select('p');
  run('adjustPhoto');
  safari('start', 1);
  safari('change', 2);
  expect(item().content!.zoom).toBe(6);
  run('adjustPhoto');
  expect(store.adjusting).toBeNull();
  safari('change', 3);
  safari('end', 3);
  expect(item().content!.zoom).toBe(6);
  expect(store.view).toEqual(view);
  safari('start', 1);
  safari('end', 2);
  expect(store.view.zoom).toBe(2);
});

test('a photo that is not loaded stays as it is', () => {
  const { store, drag, wheel, run, select } = setup(
    photo({ content: { ...content, assetId: 'missing' } })
  );
  const { doc } = store;
  select('p');
  run('adjustPhoto');
  drag({ x: 300, y: 300 }, { x: 350, y: 300 });
  wheel(300, 300, -100);
  expect(store.doc).toBe(doc);
});
