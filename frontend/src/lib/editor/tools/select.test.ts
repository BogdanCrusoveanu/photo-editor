import { afterEach, describe, expect, test, vi } from 'vitest';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import { cornerPoints, type Point } from '#lib/doc/geometry.ts';
import type { DesignDoc, Item } from '#lib/doc/types.ts';
import { ImageCache } from '../render/imageCache.ts';
import { settings } from '../panels/settings.svelte.ts';
import { itemOf, syncItems, type ItemNodes } from '../render/items.ts';
import { createTestStage } from '../render/testStage.ts';
import { EditorStore } from '../store.svelte.ts';
import { SelectTool } from './select.ts';

type Keys = { shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean };

let close = () => {};
afterEach(() => {
  settings.snap = true;
  close();
  vi.unstubAllGlobals();
});

/** The tool on a stage of its own, with what `Canvas.svelte` does around it. */
function setup(items: Item[], zoom = 1) {
  const { window, container, stage, group, overlay, handle } = createTestStage(zoom);
  const store = new EditorStore(createDoc({ width: 1000, height: 1000, items }));
  const nodes: ItemNodes = new Map();
  const images = new ImageCache(() => {});
  const tool = new SelectTool({ stage, container, group, overlay, nodes, images, store });

  let shown: DesignDoc | null = null;
  const sync = () => {
    syncItems(group, nodes, shown, store.doc, images);
    shown = store.doc;
    tool.refresh();
  };
  sync();

  const send = async (target: EventTarget, type: string, { x, y }: Point, keys: Keys, id = 1) => {
    const at = { clientX: x, clientY: y, button: 0, pointerId: id, ...keys };
    target.dispatchEvent(Object.assign(new Event(type), at));
    sync();
    await Promise.resolve();
  };
  // The browser sends the pointer event first, then the mouse event that Konva listens to.
  const down = async (at: Point, keys: Keys = {}) => {
    await send(container, 'pointerdown', at, keys);
    await send(stage.content, 'mousedown', at, keys);
  };
  const move = async (at: Point, keys: Keys = {}) => {
    await send(window, 'pointermove', at, keys);
    await send(window, 'mousemove', at, keys);
  };
  const up = async (at: Point, keys: Keys = {}) => {
    await send(window, 'pointerup', at, keys);
    await send(window, 'mouseup', at, keys);
    sync();
  };
  const click = async (at: Point, keys?: Keys) => {
    await down(at, keys);
    await up(at, keys);
  };
  const drag = async (from: Point, to: Point, keys?: Keys, steps = 10) => {
    await down(from, keys);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await move({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, keys);
    }
  };
  const press = async (key: string) => {
    window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
    sync();
    await Promise.resolve();
  };

  close = () => {
    tool.destroy();
    stage.destroy();
  };
  const doubleClick = (at: Point) => send(container, 'dblclick', at, {});

  return {
    store,
    doubleClick,
    click,
    down,
    move,
    up,
    drag,
    press,
    /** Only what one of the two hears: the tool itself, or the handles. */
    pointerDown: (at: Point) => send(container, 'pointerdown', at, {}),
    grab: (at: Point) => send(stage.content, 'mousedown', at, {}),
    isPointing: () => tool.isPointing,
    shaking: () => tool.shaking,
    guides: () => tool.guides,
    cancelPointer: (id: number) => send(window, 'pointercancel', { x: 0, y: 0 }, {}, id),
    select: (...ids: string[]) => {
      store.selection = ids;
      sync();
    },
    undo: () => {
      store.undo();
      sync();
    },
    handle,
    shape: (id: string) => nodes.get(id)!,
    item: (id: string) => store.doc.items.find((item) => item.id === id)!
  };
}

const box = (id: string, x: number, y: number, more: Parameters<typeof createShape>[0] = {}) =>
  createShape({ id, x, y, w: 100, h: 100, ...more });

describe('selecting', () => {
  test('click, Shift+click and a click beside everything', async () => {
    const { store, click } = setup([box('a', 200, 200), box('b', 500, 200)]);
    await click({ x: 200, y: 200 });
    expect(store.selection).toEqual(['a']);
    await click({ x: 500, y: 200 }, { shiftKey: true });
    expect(store.selection).toEqual(['a', 'b']);
    await click({ x: 200, y: 200 }, { shiftKey: true });
    expect(store.selection).toEqual(['b']);
    await click({ x: 800, y: 800 });
    expect(store.selection).toEqual([]);
  });

  test('Alt+click goes one deeper each time, and round again', async () => {
    const { store, click } = setup([
      box('back', 200, 200),
      box('mid', 200, 200),
      box('top', 200, 200)
    ]);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      await click({ x: 200, y: 200 }, { altKey: true });
      seen.push(...store.selection);
    }
    expect(seen).toEqual(['top', 'mid', 'back', 'top']);
  });

  test('a rectangle selects what it touches, and Escape brings the old selection back', async () => {
    const { store, drag, up, press, select } = setup([box('a', 200, 200), box('b', 500, 200)]);
    await drag({ x: 50, y: 50 }, { x: 470, y: 300 });
    expect(store.live?.kind).toBe('marquee');
    await up({ x: 470, y: 300 });
    expect(store.selection).toEqual(['a', 'b']);
    expect(store.live).toBeNull();

    select('b');
    await drag({ x: 50, y: 50 }, { x: 170, y: 170 }, { shiftKey: true });
    expect(store.selection).toEqual(['b', 'a']);
    await press('Escape');
    expect(store.selection).toEqual(['b']);
  });

  test('Escape before a press becomes a drag brings the old selection back', async () => {
    const { store, down, press, up, select } = setup([box('a', 200, 200), box('b', 500, 200)]);
    select('b');
    await down({ x: 200, y: 200 });
    expect(store.selection).toEqual(['a']);
    await press('Escape');
    await up({ x: 200, y: 200 });
    expect(store.selection).toEqual(['b']);
  });

  test('an undo during a rectangle does not leave a removed item selected', async () => {
    const { store, drag, undo, select } = setup([box('a', 200, 200)]);
    store.commit('Add', (doc) => ({ ...doc, items: [...doc.items, box('new', 500, 500)] }));
    select('new');
    await drag({ x: 50, y: 50 }, { x: 170, y: 170 }, { shiftKey: true });
    undo();
    expect(store.selection).not.toContain('new');
  });
});

describe('moving', () => {
  test('is one undo entry, and Shift keeps to one axis', async () => {
    const { store, drag, up, item, undo } = setup([box('a', 200, 200)]);
    await drag({ x: 200, y: 200 }, { x: 260, y: 230 });
    expect(item('a').x).toBe(200);
    expect(store.live).toMatchObject({ kind: 'move', x: 260, y: 230 });
    await up({ x: 260, y: 230 });
    expect(item('a')).toMatchObject({ x: 260, y: 230 });
    undo();
    expect(item('a')).toMatchObject({ x: 200, y: 200 });
    expect(store.canUndo).toBe(false);

    await drag({ x: 200, y: 200 }, { x: 260, y: 230 }, { shiftKey: true });
    await up({ x: 260, y: 230 }, { shiftKey: true });
    expect(item('a')).toMatchObject({ x: 260, y: 200 });
  });

  test('Alt leaves the original and moves a copy', async () => {
    const { store, drag, up, item } = setup([box('a', 200, 200)]);
    await drag({ x: 200, y: 200 }, { x: 300, y: 200 }, { altKey: true });
    await up({ x: 300, y: 200 }, { altKey: true });
    expect(store.doc.items).toHaveLength(2);
    expect(item('a').x).toBe(200);
    expect(item(store.selection[0]!).x).toBe(300);
    expect(store.undoLabel).toBe('Duplicate');
  });

  test('Escape puts everything back, a cancelled second finger does not', async () => {
    const { store, drag, press, cancelPointer, shape } = setup([box('a', 200, 200)]);
    await drag({ x: 200, y: 200 }, { x: 300, y: 300 });
    await cancelPointer(2);
    expect(shape('a').x()).toBe(300);
    await press('Escape');
    expect(shape('a').x()).toBe(200);
    expect(store.canUndo).toBe(false);
  });

  test('a lock on the position allows selecting only, a full lock lets the click through', async () => {
    const { store, drag, up, item, click } = setup([
      box('behind', 500, 200),
      box('pos', 200, 200, { lock: 'position' }),
      box('all', 500, 200, { lock: 'all' })
    ]);
    await drag({ x: 200, y: 200 }, { x: 300, y: 300 });
    await up({ x: 300, y: 300 });
    expect(store.selection).toEqual(['pos']);
    expect(item('pos')).toMatchObject({ x: 200, y: 200 });
    await click({ x: 500, y: 200 });
    expect(store.selection).toEqual(['behind']);
  });
});

describe('the lock of an item that someone tries to drag', () => {
  const items = () => [box('a', 200, 200), box('locked', 500, 200, { lock: 'position' })];

  test('shakes once for each drag, and not for a click', async () => {
    const frames: (() => void)[] = [];
    let now = 0;
    const { down, move, up, click, shaking } = setup(items());
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => frames.push(frame));
    vi.stubGlobal('performance', { now: () => now });
    const run = () => frames.splice(0).forEach((frame) => frame());
    await click({ x: 500, y: 200 });
    expect(shaking()).toBeNull();
    await down({ x: 500, y: 200 });
    await move({ x: 520, y: 200 });
    expect(shaking()).toBe('locked');
    now = 100;
    run();
    expect(shaking()).toBe('locked');
    now = 200;
    run();
    expect(shaking()).toBeNull();
    // Still the same drag.
    await move({ x: 560, y: 200 });
    expect(shaking()).toBeNull();
    await up({ x: 560, y: 200 });
  });

  test('shakes too when others move with the pointer, but not when one of those is dragged', async () => {
    const { drag, press, select, shaking, shape } = setup(items());
    select('a', 'locked');
    await drag({ x: 200, y: 200 }, { x: 230, y: 200 });
    expect(shaking()).toBeNull();
    await press('Escape');
    await drag({ x: 500, y: 200 }, { x: 530, y: 200 });
    expect(shaking()).toBe('locked');
    expect(shape('a').x()).toBe(230);
    expect(shape('locked').x()).toBe(500);
  });

  test('stays still for who wants less motion', async () => {
    const { drag, shaking } = setup(items());
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await drag({ x: 500, y: 200 }, { x: 530, y: 200 });
    expect(shaking()).toBeNull();
  });
});

describe('the handles', () => {
  test('a corner of a turned item keeps the ratio and the opposite corner', async () => {
    const start = box('a', 400, 400, { w: 200, h: 120, rotation: 30 });
    const { store, drag, up, item, handle, select } = setup([start]);
    select('a');
    const to = { x: 620, y: 560 };
    await drag(handle('bottom-right'), to);
    expect(store.live?.kind).toBe('resize');
    await up(to);
    const after = item('a');
    expect(after.w).toBeGreaterThan(210);
    expect(after.w / after.h).toBeCloseTo(200 / 120, 3);
    const [was] = cornerPoints(start);
    const [is] = cornerPoints(after);
    expect(Math.hypot(is.x - was.x, is.y - was.y)).toBeLessThan(0.05);
    expect(store.undoLabel).toBe('Resize');
  });

  test('several items resize together, and one undo restores all of them', async () => {
    const items = [box('a', 200, 200), box('b', 400, 200), box('c', 300, 400)];
    const { store, drag, up, item, handle, select, undo } = setup(items);
    select('a', 'b', 'c');
    const from = handle('bottom-right');
    const to = { x: from.x + 150, y: from.y + 150 };
    await drag(from, to);
    await up(to);
    for (const id of ['a', 'b', 'c']) expect(item(id).w).toBeCloseTo(150, 1);
    undo();
    expect(store.doc.items).toEqual(items);
    expect(store.canUndo).toBe(false);
  });

  // At a low zoom, 4 design pixels are less than one screen pixel, which Konva does not accept.
  test.each([1, 0.25, 0.05])(
    'a side stops at 4 px at zoom %f, also on a slow drag',
    async (zoom) => {
      const { drag, up, item, handle, select } = setup(
        [box('a', 500, 500, { w: 400, h: 400 })],
        zoom
      );
      select('a');
      const from = handle('middle-right');
      const left = 300 * zoom;
      // Up to the other edge, in steps of a third of a screen pixel, and not past it.
      const to = { x: left, y: from.y };
      await drag(from, to, {}, Math.ceil((from.x - left) * 3));
      await up(to);
      expect(item('a')).toMatchObject({ x: 302, w: 4, h: 400 });
    }
  );

  test('a rotation follows the pointer past 180 degrees and changes no size', async () => {
    const { store, down, move, up, item, handle, select } = setup([box('a', 400, 400)]);
    select('a');
    const from = handle('rotater');
    const radius = 400 - from.y;
    const at = (degrees: number) => {
      const angle = (degrees * Math.PI) / 180;
      return { x: 400 + radius * Math.sin(angle), y: 400 - radius * Math.cos(angle) };
    };
    await down(from);
    for (let angle = 10; angle <= 230; angle += 10) await move(at(angle));
    expect(store.live?.kind).toBe('rotate');
    expect(store.live?.rotation).toBeCloseTo(-130, 3);
    await up(at(230));
    expect(item('a')).toMatchObject({ x: 400, y: 400, w: 100, h: 100, rotation: -130 });
  });

  test('an item thinner than a screen pixel still turns', async () => {
    const thin = box('a', 5000, 5000, { w: 4000, h: 4 });
    const { drag, up, item, handle, select } = setup([thin], 0.1);
    select('a');
    const from = handle('rotater');
    const to = { x: 500 + (500 - from.y), y: 500 };
    await drag(from, to);
    await up(to);
    expect(item('a').rotation).toBeCloseTo(90, 1);
  });

  test('a pen that is cancelled on a handle is not taken for the finger that comes next', async () => {
    const { store, pointerDown, cancelPointer, grab, move, isPointing, handle, select } = setup([
      box('a', 400, 400)
    ]);
    select('a');
    const from = handle('bottom-right');
    await pointerDown(from);
    await cancelPointer(1);
    await grab(from);
    await move({ x: from.x + 40, y: from.y + 40 });
    expect(store.live?.kind).toBe('resize');
    expect(isPointing()).toBe(false);
  });

  test('Escape puts back a resize', async () => {
    const { store, drag, press, handle, select, shape } = setup([box('a', 400, 400)]);
    select('a');
    await drag(handle('middle-right'), { x: 600, y: 400 });
    expect(itemOf(shape('a')).w).toBeCloseTo(250, 1);
    await press('Escape');
    expect(itemOf(shape('a')).w).toBe(100);
    expect(shape('a').x()).toBe(400);
    expect(store.canUndo).toBe(false);
  });
});

describe('snapping', () => {
  const items = () => [box('a', 200, 200), box('b', 500, 500)];

  test('a move snaps, with guides that vanish on release', async () => {
    const { drag, up, item, guides } = setup(items());
    await drag({ x: 200, y: 200 }, { x: 496, y: 300 });
    expect(guides()).not.toEqual([]);
    await up({ x: 496, y: 300 });
    expect(guides()).toEqual([]);
    expect(item('a')).toMatchObject({ x: 500, y: 300 });
  });

  test('Escape takes the guides away too', async () => {
    const { drag, press, guides } = setup(items());
    await drag({ x: 200, y: 200 }, { x: 496, y: 300 });
    await press('Escape');
    expect(guides()).toEqual([]);
  });

  test('Mod turns it off while held, and so does the setting', async () => {
    const { drag, up, item, guides } = setup(items());
    await drag({ x: 200, y: 200 }, { x: 496, y: 300 }, { ctrlKey: true });
    expect(guides()).toEqual([]);
    await up({ x: 496, y: 300 });
    expect(item('a').x).toBe(496);

    settings.snap = false;
    await drag({ x: 496, y: 300 }, { x: 497, y: 700 });
    await up({ x: 497, y: 700 });
    expect(item('a').x).toBe(497);
  });

  test('Mod turns it off for a resize too', async () => {
    const { drag, up, item, handle, select, guides } = setup(items());
    select('a');
    const from = handle('middle-right');
    const to = { x: 447, y: from.y };
    await drag(from, to, { ctrlKey: true });
    expect(guides()).toEqual([]);
    await up(to, { ctrlKey: true });
    expect(item('a').w).toBe(297);
  });

  test('a line closer than the minimum size shows no guide', async () => {
    // Its left edge is 2 px before that of the other one.
    const { drag, up, item, handle, select, guides } = setup([
      box('a', 498, 200),
      box('b', 500, 500)
    ]);
    select('a');
    const from = handle('middle-right');
    const to = { x: 450, y: from.y };
    await drag(from, to);
    expect(guides()).toEqual([]);
    await up(to);
    expect(item('a').w).toBe(4);
  });

  test.each([1, 0.5])('a resize snaps the dragged edge at zoom %f', async (zoom) => {
    const { drag, up, item, handle, select, guides } = setup(items(), zoom);
    select('a');
    const from = handle('middle-right');
    const to = { x: 447 * zoom, y: from.y };
    await drag(from, to);
    expect(guides()).not.toEqual([]);
    await up(to);
    expect(guides()).toEqual([]);
    expect(item('a')).toMatchObject({ x: 300, w: 300, h: 100 });
  });
});

describe('swapping collage cells', () => {
  const content = { assetId: 'a', fit: 'cover' as const, zoom: 2, panX: 0.5, panY: 0 };
  const cell = (id: string, x: number, more: Parameters<typeof createPhoto>[0] = {}) =>
    createPhoto({ id, x, y: 200, w: 200, h: 200, cell: id, lock: 'position', ...more });
  const cells = () => [cell('left', 200, { content }), cell('right', 500)];

  test('a drag to another cell moves the photo, as one undo step', async () => {
    const { store, drag, up, item, undo, shaking } = setup(cells());
    await drag({ x: 200, y: 200 }, { x: 500, y: 200 });
    expect(shaking()).toBeNull();
    await up({ x: 500, y: 200 });
    expect(item('left')).toMatchObject({ content: null, x: 200, cell: 'left' });
    expect(item('right')).toMatchObject({ content, x: 500, cell: 'right' });
    expect(store.selection).toEqual(['right']);
    expect(store.undoLabel).toBe('Swap photos');
    undo();
    expect(item('left')).toMatchObject({ content });
    expect(store.canUndo).toBe(false);
  });

  test('a release beside the cells, or Escape, changes nothing', async () => {
    const { store, drag, up, press } = setup(cells());
    const before = store.doc;
    await drag({ x: 200, y: 200 }, { x: 800, y: 800 });
    await up({ x: 800, y: 800 });
    await drag({ x: 200, y: 200 }, { x: 500, y: 200 });
    await press('Escape');
    await up({ x: 500, y: 200 });
    expect(store.doc).toBe(before);
    expect(store.live).toBeNull();
  });

  test('works with all cells selected, as they are after adding photos', async () => {
    const { drag, up, item, select } = setup(cells());
    select('left', 'right');
    await drag({ x: 200, y: 200 }, { x: 500, y: 200 });
    await up({ x: 500, y: 200 });
    expect(item('right')).toMatchObject({ content });
  });

  test('gives way to a selected item that can move', async () => {
    const { drag, up, item, select } = setup([...cells(), box('free', 700, 700)]);
    select('left', 'free');
    await drag({ x: 200, y: 200 }, { x: 500, y: 200 });
    await up({ x: 500, y: 200 });
    expect(item('free').x).toBe(1000);
    expect(item('left')).toMatchObject({ content });
  });

  test('a drag that starts on an empty cell only shakes its lock', async () => {
    const empty = setup(cells());
    await empty.drag({ x: 500, y: 200 }, { x: 200, y: 200 });
    expect(empty.shaking()).toBe('right');
  });
});

describe('groups', () => {
  const grouped = () => [
    createShape({ id: 'a', x: 100, y: 100, w: 100, h: 100, groupId: 'g' }),
    createShape({ id: 'b', x: 300, y: 100, w: 100, h: 100, groupId: 'g' }),
    createShape({ id: 'c', x: 500, y: 500, w: 100, h: 100 })
  ];
  const a = { x: 100, y: 100 };
  const b = { x: 300, y: 100 };

  test('a click selects the group, and a double-click one member', async () => {
    const { store, click, doubleClick } = setup(grouped());
    await click(a);
    expect(store.selection).toEqual(['a', 'b']);
    await click(a);
    await doubleClick(a);
    expect(store.selection).toEqual(['a']);
    // It stays alone while it is clicked, and another member is the group again.
    await click(a);
    expect(store.selection).toEqual(['a']);
    await click(b);
    expect(store.selection).toEqual(['b', 'a']);
  });

  test('a drag moves all members, as one undo step, and a locked one stays', async () => {
    const items = [...grouped(), createShape({ id: 'd', x: 700, y: 700, groupId: 'g' })];
    items[1]!.lock = 'position';
    items[3]!.visible = false;
    settings.snap = false;
    const { store, drag, up } = setup(items);
    await drag(a, { x: 150, y: 120 });
    await up({ x: 150, y: 120 });
    const at = store.doc.items.map((item) => [item.id, item.x, item.y]);
    expect(at).toEqual([
      ['a', 150, 120],
      ['b', 300, 100],
      ['c', 500, 500],
      // A hidden member goes along.
      ['d', 750, 720]
    ]);
    store.undo();
    expect(store.doc.items[0]!.x).toBe(100);
    expect(store.canUndo).toBe(false);
  });

  test('a dragged copy of a group also has its locked member', async () => {
    const items = grouped();
    items[1]!.lock = 'position';
    const { store, drag, up } = setup(items);
    await drag(a, { x: 100, y: 300 }, { altKey: true });
    await up({ x: 100, y: 300 }, { altKey: true });
    expect(store.doc.items).toHaveLength(5);
    expect(store.selection).toHaveLength(2);
  });
});

describe('scaling and rotating a group', () => {
  /** `h` is hidden, to the right of the two that show. */
  const items = () => [
    box('a', 300, 300, { groupId: 'g' }),
    box('b', 500, 300, { groupId: 'g' }),
    box('h', 700, 300, { groupId: 'g', visible: false })
  ];

  test('a corner keeps the arrangement, also of a hidden member, in one undo step', async () => {
    settings.snap = false;
    const { store, drag, up, item, handle, select, undo } = setup(items());
    select('a', 'b', 'h');
    // The box is around what shows: 300 × 100 from (250, 250).
    expect(handle('bottom-right')).toEqual({ x: 550, y: 350 });
    await drag({ x: 550, y: 350 }, { x: 850, y: 450 });
    await up({ x: 850, y: 450 });
    expect(item('a')).toMatchObject({ x: 350, y: 350, w: 200, h: 200 });
    expect(item('b')).toMatchObject({ x: 750, y: 350, w: 200, h: 200 });
    expect(item('h')).toMatchObject({ x: 1150, y: 350, w: 200, h: 200 });
    undo();
    expect(item('h')).toMatchObject({ x: 700, y: 300, w: 100, h: 100 });
    expect(store.canUndo).toBe(false);
  });

  test('a rotation keeps it too', async () => {
    const { store, drag, up, item, handle, select } = setup(items());
    select('a', 'b', 'h');
    const from = handle('rotater');
    const to = { x: 400 + (300 - from.y), y: 300 };
    await drag(from, to);
    await up(to);
    for (const [id, y] of [
      ['a', 200],
      ['b', 400],
      ['h', 600]
    ] as const) {
      expect(item(id).x).toBeCloseTo(400, 0);
      expect(item(id).y).toBeCloseTo(y, 0);
      expect(item(id).rotation).toBeCloseTo(90, 0);
    }
    expect(store.canUndo).toBe(true);
  });

  test('a locked member stays', async () => {
    settings.snap = false;
    const locked = items();
    locked[1]!.lock = 'position';
    const { drag, up, item, handle, select } = setup(locked);
    select('a', 'b', 'h');
    await drag(handle('bottom-right'), { x: 450, y: 450 });
    await up({ x: 450, y: 450 });
    expect(item('a')).toMatchObject({ w: 200, h: 200 });
    expect(item('b')).toMatchObject({ x: 500, y: 300, w: 100, h: 100 });
  });
});

describe('a hidden member at its limit', () => {
  const items = () => [
    box('a', 300, 300, { groupId: 'g' }),
    box('b', 500, 300, { groupId: 'g' }),
    box('h', 700, 300, { w: 10, h: 10, groupId: 'g', visible: false })
  ];

  test('stops a resize of the group, which keeps its arrangement', async () => {
    settings.snap = false;
    const { drag, up, item, handle, select } = setup(items());
    select('a', 'b', 'h');
    const to = { x: 260, y: 260 };
    await drag(handle('bottom-right'), to);
    await up(to);
    // Down to 0.4 of what it was, where the hidden one has the smallest side.
    expect(item('a').w).toBeCloseTo(40, 1);
    expect(item('h').w).toBeCloseTo(4, 1);
    expect(item('b').x - item('a').x).toBeCloseTo(80, 1);
    expect(item('h').x - item('a').x).toBeCloseTo(160, 1);
  });
});
