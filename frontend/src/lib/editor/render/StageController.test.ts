// Every row of `shortcuts.md § Touch`, from the touches to the design.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import type { Point } from '#lib/doc/geometry.ts';
import type { Item } from '#lib/doc/types.ts';
import { EditorStore } from '../store.svelte.ts';
import type { MenuTarget } from '../tools/select.ts';
import { StageController } from './StageController.ts';
import { installFakeDom } from './testStage.ts';

type Recorded = [
  time: number,
  type: 'down' | 'move' | 'up' | 'cancel',
  id: number,
  x: number,
  y: number
];

let close = () => {};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A design of 1000 by 1000 on a canvas of the same size, not zoomed. */
function setup(...items: Item[]) {
  const { window, container } = installFakeDom();
  const store = new EditorStore(createDoc({ width: 1000, height: 1000, items }));
  const menus: (Point & { of: MenuTarget })[] = [];
  const controller = new StageController(container, {
    store,
    onview: (view) => (store.view = view),
    onmenu: (at, of) => menus.push({ ...at, of }),
    urlOf: () => ''
  });
  close = () => controller.destroy();
  // What the effects in `Canvas.svelte` do.
  const sync = () => {
    controller.setDoc(store.doc);
    controller.refreshSelection();
  };
  controller.setSize(1000, 1000);
  sync();
  controller.zoomTo(1);

  const send = (target: EventTarget, type: string, more: object) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries({ timeStamp: performance.now(), ...more })) {
      Object.defineProperty(event, key, { value });
    }
    target.dispatchEvent(event);
    sync();
    return event;
  };
  /** Plays a list of touches at its own times, which count from now. */
  const play = (events: Recorded[], keys: { shiftKey?: boolean } = {}) => {
    const start = performance.now();
    for (const [time, type, pointerId, clientX, clientY] of events) {
      vi.advanceTimersByTime(start + time - performance.now());
      const at = { pointerId, pointerType: 'touch', button: 0, clientX, clientY, ...keys };
      send(type === 'down' ? container : window, `pointer${type}`, at);
    }
  };
  return {
    store,
    controller,
    container,
    menus,
    play,
    /** A mouse or a pen, with its button down until `up`. */
    point: (type: 'down' | 'move' | 'up', x: number, y: number, pointerType = 'mouse') => {
      const at = { pointerId: 99, pointerType, button: 0, clientX: x, clientY: y };
      send(type === 'down' ? container : window, `pointer${type}`, at);
      // Browsers say this after every button that goes up, if the pointer was captured.
      if (type === 'up') send(container, 'lostpointercapture', at);
    },
    send: (type: string, more: object) => send(container, type, more),
    select: (...ids: string[]) => {
      store.selection = ids;
      sync();
    },
    item: (id: string) => store.doc.items.find((item) => item.id === id)!
  };
}

const shape = (id: string, x: number, y: number, more: Parameters<typeof createShape>[0] = {}) =>
  createShape({ id, x, y, w: 200, h: 100, ...more });

const tap = (x: number, y: number): Recorded[] => [
  [0, 'down', 1, x, y],
  [60, 'up', 1, x, y]
];

/** Two fingers around (300, 300) that go to twice the distance, turned by 90°, and stay on. */
const spread: Recorded[] = [
  [0, 'down', 1, 250, 300],
  [10, 'down', 2, 350, 300],
  [30, 'move', 1, 300, 200],
  [40, 'move', 2, 300, 400]
];
const lift: Recorded[] = [
  [50, 'up', 1, 300, 200],
  [60, 'up', 2, 300, 400]
];

describe('tap and drag', () => {
  test('a tap selects, and one beside everything selects nothing', () => {
    const { store, play } = setup(shape('a', 300, 300));
    play(tap(300, 300));
    expect(store.selection).toEqual(['a']);
    play(tap(800, 800));
    expect(store.selection).toEqual([]);
  });

  test('a drag moves an item, as one undo step', () => {
    const { store, play, item } = setup(shape('a', 300, 300));
    play([
      [0, 'down', 1, 300, 300],
      [16, 'move', 1, 304, 300],
      [32, 'move', 1, 330, 310],
      [48, 'move', 1, 360, 340],
      [64, 'up', 1, 360, 340]
    ]);
    expect(item('a')).toMatchObject({ x: 360, y: 340 });
    store.undo();
    expect(item('a')).toMatchObject({ x: 300, y: 300 });
    expect(store.canUndo).toBe(false);
  });

  test('with the hand tool a drag moves the view', () => {
    const { store, play, item } = setup(shape('a', 300, 300));
    store.tool = 'hand';
    const { x, y, zoom } = store.view;
    play([
      [0, 'down', 1, 300, 300],
      [16, 'move', 1, 340, 320],
      [32, 'up', 1, 350, 330]
    ]);
    expect(store.view).toEqual({ zoom, x: x + 50, y: y + 30 });
    expect(item('a').x).toBe(300);
  });
});

describe('two fingers on the selected item', () => {
  test('scale and rotate it around their middle, as one undo step', () => {
    const { store, play, item, select } = setup(shape('a', 320, 300));
    select('a');
    const { view } = store;
    play(spread);
    expect(store.live).toMatchObject({ kind: 'pinch', w: 400, h: 200, rotation: 90 });
    expect(item('a').w).toBe(200);
    play(lift);
    expect(item('a')).toMatchObject({ x: 300, y: 340, w: 400, h: 200, rotation: 90 });
    expect(store.view).toEqual(view);
    expect(store.live).toBeNull();
    store.undo();
    expect(item('a')).toMatchObject({ x: 320, y: 300, w: 200, h: 100, rotation: 0 });
    expect(store.canUndo).toBe(false);
  });

  test('turn an item that is turned already, and leave its angle when they only spread', () => {
    const { play, item, select } = setup(shape('a', 300, 300, { rotation: 30 }));
    select('a');
    play([
      [0, 'down', 1, 260, 300],
      [10, 'down', 2, 340, 300],
      [30, 'move', 1, 220, 298],
      [40, 'move', 2, 380, 302],
      [50, 'up', 1, 220, 298],
      [60, 'up', 2, 380, 302]
    ]);
    expect(item('a').rotation).toBe(30);
    expect(item('a').w).toBeCloseTo(400, 0);
    play([...spread, ...lift]);
    expect(item('a').rotation).toBe(120);
  });

  test('change several items together, and none of them gets too small', () => {
    const { play, item, select } = setup(
      shape('a', 200, 300),
      shape('b', 400, 300, { h: 40, rotation: 90 })
    );
    select('a', 'b');
    play([...spread, ...lift]);
    expect(item('a')).toMatchObject({ x: 300, y: 100, w: 400, rotation: 90 });
    expect(item('b')).toMatchObject({ x: 300, y: 500, h: 80, rotation: 180 });
    play([
      [0, 'down', 1, 100, 300],
      [10, 'down', 2, 500, 300],
      [30, 'move', 1, 299, 300],
      [40, 'move', 2, 301, 300],
      [50, 'up', 1, 299, 300],
      [60, 'up', 2, 301, 300]
    ]);
    expect(item('b').h).toBe(4);
    expect(item('a').w).toBe(20);
  });

  test('take over from a drag, which is put back first', () => {
    const { store, play, item, select } = setup(shape('a', 300, 300));
    select('a');
    play([
      [0, 'down', 1, 300, 300],
      [20, 'move', 1, 260, 300],
      [40, 'down', 2, 360, 300],
      [60, 'move', 2, 460, 300],
      [80, 'up', 2, 460, 300],
      [90, 'up', 1, 260, 300]
    ]);
    // Twice as large around (310, 300), which has moved to 360.
    expect(item('a')).toMatchObject({ x: 340, y: 300, w: 400, h: 200 });
    store.undo();
    expect(store.canUndo).toBe(false);
  });

  test('keep the item when they leave it, and the browser can put it back', () => {
    const { store, play, item, select } = setup(shape('a', 300, 300));
    select('a');
    const { view } = store;
    play([...spread, [50, 'move', 1, 900, 900], [60, 'cancel', 1, 0, 0], [60, 'cancel', 2, 0, 0]]);
    expect(store.view).toEqual(view);
    expect(item('a').w).toBe(200);
    expect(store.canUndo).toBe(false);
    expect(store.live).toBeNull();
  });
});

describe('two fingers elsewhere', () => {
  test.each([
    ['on nothing', [], 'none'],
    ['on an item that is not selected', [], 'item'],
    ['on an item that is locked', ['a'], 'locked']
  ] as const)('%s zoom and move the view, without an undo step', (_, selected, what) => {
    const items =
      what === 'none'
        ? []
        : [shape('a', 300, 300, { lock: what === 'locked' ? 'position' : 'none' })];
    const { store, play, select } = setup(...items);
    select(...selected);
    const { x, y } = store.view;
    const { doc } = store;
    play([
      [0, 'down', 1, 250, 300],
      [10, 'down', 2, 350, 300],
      [30, 'move', 1, 220, 340],
      [40, 'move', 2, 420, 340],
      [50, 'up', 1, 220, 340],
      [60, 'up', 2, 420, 340]
    ]);
    // What was at (300, 300) is now at (320, 340).
    expect(store.view.zoom).toBeCloseTo(2);
    expect(store.view.x).toBeCloseTo(320 - (300 - x) * 2);
    expect(store.view.y).toBeCloseTo(340 - (300 - y) * 2);
    expect(store.doc).toBe(doc);
    expect(store.canUndo).toBe(false);
    expect(store.selection).toEqual(selected);
  });
});

test('a double tap on a photo adjusts it inside its frame', () => {
  const content = { assetId: 'x', fit: 'cover', zoom: 1, panX: 0, panY: 0 } as const;
  const { store, play } = setup(
    createPhoto({ id: 'photo', x: 300, y: 300, w: 200, h: 200, content }),
    shape('shape', 700, 700)
  );
  play([...tap(700, 700), [150, 'down', 2, 702, 700], [200, 'up', 2, 702, 700]]);
  expect(store.mode).toEqual({ kind: 'normal' });
  vi.advanceTimersByTime(1000);
  play([...tap(300, 300), [150, 'down', 2, 302, 300], [200, 'up', 2, 302, 300]]);
  expect(store.mode).toEqual({ kind: 'adjustPhoto', id: 'photo' });
  expect(store.selection).toEqual(['photo']);
});

describe('a press for 500 ms', () => {
  test('selects the item and opens its menu, while the finger is still down', () => {
    const { store, play, menus } = setup(shape('a', 300, 300), shape('b', 700, 300));
    play([[0, 'down', 1, 310, 305]]);
    vi.advanceTimersByTime(499);
    expect(menus).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(menus).toEqual([{ x: 310, y: 305, of: 'selection' }]);
    expect(store.selection).toEqual(['a']);
    play([
      [10, 'move', 1, 400, 400],
      [20, 'up', 1, 400, 400]
    ]);
    expect(store.canUndo).toBe(false);
  });

  test('keeps a selection that the item is part of, also beside everything', () => {
    const { store, play, menus, select } = setup(shape('a', 300, 300), shape('b', 700, 300));
    select('a', 'b');
    play([[0, 'down', 1, 300, 300]]);
    vi.advanceTimersByTime(500);
    expect(store.selection).toEqual(['a', 'b']);
    play([
      [0, 'up', 1, 300, 300],
      [10, 'down', 2, 800, 800]
    ]);
    vi.advanceTimersByTime(500);
    expect(menus.map((menu) => menu.of)).toEqual(['selection', 'canvas']);
    expect(store.selection).toEqual(['a', 'b']);
  });
});

test('a tap with two fingers undoes, and one with three does it again', () => {
  const { store, play, item, select } = setup(shape('a', 300, 300));
  select('a');
  store.commit('Move', (doc) => ({ ...doc, items: [{ ...doc.items[0]!, x: 500 }] }));
  const two: Recorded[] = [
    [0, 'down', 1, 480, 300],
    [15, 'down', 2, 560, 300],
    [80, 'up', 2, 560, 302],
    [90, 'up', 1, 480, 300]
  ];
  play(two);
  expect(item('a').x).toBe(300);
  play([...two.slice(0, 2), [30, 'down', 3, 640, 300], ...two.slice(2), [95, 'up', 3, 640, 300]]);
  expect(item('a').x).toBe(500);
  expect(store.selection).toEqual(['a']);
});

test('a double tap with Shift ends with the photo not selected, and adjusts nothing', () => {
  const content = { assetId: 'x', fit: 'cover', zoom: 1, panX: 0, panY: 0 } as const;
  const { store, play } = setup(
    createPhoto({ id: 'photo', x: 300, y: 300, w: 200, h: 200, content })
  );
  play([...tap(300, 300), [150, 'down', 2, 300, 300], [200, 'up', 2, 300, 300]], {
    shiftKey: true
  });
  expect(store.selection).toEqual([]);
  expect(store.mode).toEqual({ kind: 'normal' });
});

describe('a mouse or a pen together with fingers', () => {
  test.each(['a click with the hand tool', 'a held drag of a locked item'])(
    'after %s, a finger drags alone',
    (what) => {
      const { store, play, point, item } = setup(
        shape('a', 300, 300),
        shape('locked', 700, 700, { lock: 'position' })
      );
      if (what.includes('hand')) {
        store.tool = 'hand';
        point('down', 500, 100);
        point('up', 500, 100);
        store.tool = 'select';
      } else {
        point('down', 700, 700);
        point('move', 720, 700);
      }
      play([
        [0, 'down', 1, 300, 300],
        [20, 'move', 1, 340, 300]
      ]);
      point('move', 900, 900);
      point('up', 900, 900);
      expect(store.live).toMatchObject({ kind: 'move', x: 340, y: 300 });
      play([
        [0, 'move', 1, 350, 320],
        [10, 'up', 1, 350, 320]
      ]);
      expect(item('a')).toMatchObject({ x: 350, y: 320 });
    }
  );

  test.each([
    ['tap', [...tap(700, 700)]],
    [
      'drag',
      [
        [0, 'down', 1, 700, 700],
        [20, 'move', 1, 760, 760],
        [40, 'up', 1, 760, 760]
      ]
    ],
    [
      'two-finger tap',
      [
        [0, 'down', 1, 600, 700],
        [5, 'down', 2, 700, 700],
        [50, 'up', 1, 600, 700],
        [55, 'up', 2, 700, 700]
      ]
    ],
    [
      'pinch',
      [
        [0, 'down', 1, 600, 700],
        [5, 'down', 2, 700, 700],
        [20, 'move', 2, 800, 700],
        [50, 'up', 1, 600, 700],
        [55, 'up', 2, 800, 700]
      ]
    ],
    [
      'long press',
      [
        [0, 'down', 1, 700, 700],
        [600, 'move', 1, 700, 701],
        [700, 'up', 1, 700, 701]
      ]
    ]
  ] as [string, Recorded[]][])('a %s of a palm leaves the drag of a pen alone', (_, palm) => {
    const { store, play, point, item, menus } = setup(shape('a', 300, 300), shape('b', 700, 700));
    store.commit('Move', (doc) => ({
      ...doc,
      items: [{ ...doc.items[0]!, y: 310 }, doc.items[1]!]
    }));
    const { view } = store;
    point('down', 300, 310, 'pen');
    point('move', 350, 310, 'pen');
    play(palm);
    expect(store.live).toMatchObject({ kind: 'move', x: 350, y: 310 });
    point('move', 400, 330, 'pen');
    point('up', 400, 330, 'pen');
    expect(item('a')).toMatchObject({ x: 400, y: 330 });
    expect(item('b')).toMatchObject({ x: 700, y: 700 });
    expect(store.view).toEqual(view);
    expect(menus).toEqual([]);
  });

  test('a palm leaves a pen alone that moves the view', () => {
    const { store, play, send } = setup(shape('a', 300, 300));
    store.commit('Move', (doc) => ({ ...doc, items: [{ ...doc.items[0]!, y: 310 }] }));
    store.tool = 'hand';
    const { x, y, zoom } = store.view;
    const pen = { pointerId: 99, pointerType: 'pen', button: 0, clientY: 500 };
    send('pointerdown', { ...pen, clientX: 500 });
    send('pointermove', { ...pen, clientX: 520 });
    play([
      [0, 'down', 1, 600, 700],
      [5, 'down', 2, 700, 700],
      [50, 'up', 1, 600, 700],
      [55, 'up', 2, 700, 700]
    ]);
    expect(store.canUndo).toBe(true);
    play([
      [0, 'down', 1, 700, 700],
      [20, 'move', 1, 760, 760],
      [40, 'up', 1, 760, 760]
    ]);
    send('pointermove', { ...pen, clientX: 550 });
    expect(store.view).toEqual({ zoom, x: x + 50, y });
    // Once the pen has left, fingers count again.
    send('lostpointercapture', { ...pen, clientX: 550 });
    play([
      [0, 'down', 1, 700, 700],
      [20, 'move', 1, 730, 700],
      [40, 'up', 1, 730, 700]
    ]);
    expect(store.view).toEqual({ zoom, x: x + 80, y });
  });

  test('a finger that outlasts the drag of a pen does nothing more', () => {
    const { store, play, point } = setup(shape('a', 300, 300));
    store.tool = 'hand';
    play([
      [0, 'down', 1, 500, 500],
      [20, 'move', 1, 540, 500],
      [40, 'up', 1, 540, 500]
    ]);
    store.tool = 'select';
    const { view } = store;
    point('down', 340, 300, 'pen');
    point('move', 380, 300, 'pen');
    play([
      [0, 'down', 1, 800, 800],
      [20, 'move', 1, 850, 800]
    ]);
    point('up', 380, 300, 'pen');
    play([
      [0, 'move', 1, 900, 800],
      [10, 'up', 1, 900, 800]
    ]);
    expect(store.view).toEqual(view);
    expect(store.selection).toEqual(['a']);
  });
});

test('a finger beside the canvas does not count as a second one on a handle', () => {
  const { send } = setup();
  let kept = 0;
  const touchstart = (fingers: number, on: number) => {
    const [touches, targetTouches] = [Array(fingers).fill({}), Array(on).fill({})];
    send('touchstart', { touches, targetTouches, stopPropagation: () => kept++ });
  };
  touchstart(2, 1);
  expect(kept).toBe(0);
  touchstart(2, 2);
  expect(kept).toBe(1);
});

describe('mouse and trackpad', () => {
  test('a right-click opens the menu, and never the one of the browser', () => {
    const { store, send, menus } = setup(shape('a', 300, 300));
    const at = { clientX: 300, clientY: 300 };
    expect(send('contextmenu', { ...at, pointerType: 'mouse' }).defaultPrevented).toBe(true);
    expect(menus).toEqual([{ x: 300, y: 300, of: 'selection' }]);
    expect(store.selection).toEqual(['a']);
    // Some browsers send it for a long press as well, which has its own way here.
    expect(send('contextmenu', { ...at, pointerType: 'touch' }).defaultPrevented).toBe(true);
    expect(menus).toHaveLength(1);
  });

  test('a right-click where nothing can be selected is for the canvas', () => {
    const { store, send, menus, select } = setup(
      shape('a', 300, 300),
      shape('locked', 700, 700, { lock: 'all' })
    );
    select('a');
    for (const at of [500, 700]) {
      send('contextmenu', { clientX: at, clientY: at, pointerType: 'mouse' });
    }
    expect(menus.map((menu) => menu.of)).toEqual(['canvas', 'canvas']);
    expect(store.selection).toEqual(['a']);
    // With the hand tool nothing on the canvas is selected, so it has no menu.
    store.tool = 'hand';
    send('contextmenu', { clientX: 500, clientY: 500, pointerType: 'mouse' });
    expect(menus).toHaveLength(2);
  });

  test('a pinch in Safari zooms at the pointer, but not for fingers on the screen', () => {
    const { store, send, play } = setup();
    const { x } = store.view;
    const at = { clientX: 400, clientY: 400 };
    send('gesturestart', { ...at, scale: 1 });
    send('gesturechange', { ...at, scale: 1.5 });
    expect(send('gesturechange', { ...at, scale: 2 }).defaultPrevented).toBe(true);
    expect(store.view.zoom).toBeCloseTo(2);
    expect(store.view.x).toBeCloseTo(400 - (400 - x) * 2);
    play([[0, 'down', 1, 400, 400]]);
    expect(send('gesturestart', { ...at, scale: 3 }).defaultPrevented).toBe(true);
    expect(store.view.zoom).toBeCloseTo(2);
    // The fingers can be gone before Safari says that their pinch is over.
    play([[0, 'up', 1, 400, 400]]);
    send('gesturechange', { ...at, scale: 4 });
    send('gestureend', { ...at, scale: 4 });
    expect(store.view.zoom).toBeCloseTo(2);
  });
});

test('a photo that is added while the button is down stays selected', () => {
  const { store, point, select } = setup(shape('a', 300, 300), shape('b', 700, 700));
  select('b');
  point('down', 300, 300);
  expect(store.selection).toEqual(['a']);
  store.commit('Add photo', (doc) => ({ ...doc, items: [...doc.items, shape('new', 500, 500)] }));
  select('new');
  expect(store.selection).toEqual(['new']);
  point('up', 300, 300);
  expect(store.selection).toEqual(['new']);
});

describe('points for what is dropped', () => {
  test('are those of the design, whatever the zoom', () => {
    const { controller, store, container } = setup();
    controller.zoomTo(2);
    const { x, y } = store.view;
    expect(controller.middle).toEqual({ x: (500 - x) / 2, y: (500 - y) / 2 });
    const over = (target: unknown) =>
      controller.pointAt({ target, clientX: x + 40, clientY: y + 60 } as unknown as MouseEvent);
    expect(over(container)).toEqual({ x: 20, y: 30 });
    expect(over({})).toBeNull();
  });

  test('do not exist before there is room for the design', () => {
    const { container } = installFakeDom();
    const store = new EditorStore(createDoc({ width: 1000, height: 1000 }));
    const controller = new StageController(container, { store, onview: () => {}, urlOf: () => '' });
    close = () => controller.destroy();
    controller.setDoc(store.doc);
    expect(controller.middle).toBeNull();
    const event = { target: container, clientX: 40, clientY: 60 } as unknown as MouseEvent;
    expect(controller.pointAt(event)).toBeNull();
  });
});
