import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createDoc } from '#lib/doc/create.ts';
import { shapeChoice } from '#lib/doc/presets.ts';
import type { Stage } from '../render/items.ts';
import { EditorStore } from '../store.svelte.ts';
import { addShape, ShapeTool } from './shape.ts';

beforeEach(() => {
  vi.stubGlobal('window', { addEventListener: () => {} });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A canvas that shows the design at half size, moved by `pan`. */
function open(pan = 0) {
  const store = new EditorStore(createDoc({ width: 1000, height: 800 }));
  const stage = { scaleX: () => 0.5, x: () => pan, y: () => pan } as unknown as Stage;
  const container = { addEventListener: () => {} } as unknown as HTMLDivElement;
  const tool = new ShapeTool({ stage, container, store });
  store.tool = 'shape';
  store.shapeChoice = 'rectangle';
  return { store, tool };
}

test('a drag draws the shape as one step, selects it and goes back to selecting', () => {
  const { store, tool } = open();
  tool.press({ x: 50, y: 50 });
  tool.drag({ x: 100, y: 60 }, false);
  tool.drag({ x: 150, y: 100 }, false);
  expect(store.live).toMatchObject({ w: 200, h: 100 });
  tool.release();
  expect(store.doc.items).toHaveLength(1);
  expect(store.doc.items[0]).toMatchObject({ x: 200, y: 150, w: 200, h: 100 });
  expect(store.selection).toEqual([store.doc.items[0]!.id]);
  expect(store.tool).toBe('select');
  expect(store.live).toBeNull();
  store.undo();
  expect(store.doc.items).toEqual([]);
  expect(store.canUndo).toBe(false);
});

test.each([
  ['a click', { x: 50, y: 50 }],
  ['a drag of less than 4 px', { x: 52, y: 52 }]
])('%s adds the default size there', (_, to) => {
  const { store, tool } = open();
  tool.press({ x: 50, y: 50 });
  tool.drag(to, false);
  tool.release();
  expect(store.doc.items[0]).toMatchObject({ x: 100, y: 100, w: 320, h: 213.33 });
});

test('cancelling leaves nothing behind and keeps the tool', () => {
  const { store, tool } = open();
  tool.press({ x: 50, y: 50 });
  tool.drag({ x: 150, y: 100 }, false);
  tool.cancel();
  expect(store.doc.items).toEqual([]);
  expect(store.canUndo).toBe(false);
  expect(store.live).toBeNull();
  expect(store.tool).toBe('shape');
});

test('other tools draw nothing', () => {
  const { store, tool } = open();
  store.tool = 'select';
  tool.press({ x: 50, y: 50 });
  tool.drag({ x: 150, y: 100 }, false);
  tool.release();
  expect(store.doc.items).toEqual([]);
});

test('a shape that is added from the panel is selected', () => {
  const { store } = open();
  addShape(store, shapeChoice('star'), { x: 500, y: 400 });
  expect(store.doc.items[0]).toMatchObject({ x: 500, y: 400, name: 'Star' });
  expect(store.selection).toEqual([store.doc.items[0]!.id]);
  expect(store.undoLabel).toBe('Add shape');
});

test('Shift draws a regular shape, where the view was moved to', () => {
  const { store, tool } = open(20);
  tool.press({ x: 70, y: 70 });
  tool.drag({ x: 170, y: 90 }, true);
  tool.release();
  expect(store.doc.items[0]).toMatchObject({ x: 200, y: 200, w: 200, h: 200 });
});

test('a drag that comes back to its start adds the default size, as one step', () => {
  const { store, tool } = open();
  tool.press({ x: 50, y: 50 });
  tool.drag({ x: 150, y: 100 }, false);
  tool.drag({ x: 51, y: 51 }, false);
  tool.release();
  expect(store.doc.items).toHaveLength(1);
  expect(store.doc.items[0]).toMatchObject({ w: 320 });
  store.undo();
  expect(store.canUndo).toBe(false);
});

test('an undo during a drawing ends it, also back at the start', () => {
  const { store, tool } = open();
  tool.press({ x: 50, y: 50 });
  tool.drag({ x: 150, y: 100 }, false);
  tool.drag({ x: 51, y: 51 }, false);
  store.undo();
  tool.release();
  expect(store.doc.items).toEqual([]);
  expect(store.live).toBeNull();
});

test('choosing another tool before anything shows gives up the drawing', () => {
  const { store, tool } = open();
  tool.press({ x: 50, y: 50 });
  store.tool = 'hand';
  tool.drag({ x: 150, y: 100 }, false);
  tool.release();
  expect(store.doc.items).toEqual([]);
});

test('Escape is taken only while there is a drawing to give up', () => {
  let keydown: (event: object) => void = () => {};
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: (event: object) => void) => {
      if (type === 'keydown') keydown = listener;
    }
  });
  const { store, tool } = open();
  const escape = () => {
    const event = { key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() };
    keydown(event);
    return event.preventDefault.mock.calls.length > 0;
  };
  tool.press({ x: 50, y: 50 });
  expect(escape()).toBe(true);
  tool.press({ x: 50, y: 50 });
  store.tool = 'select';
  expect(escape()).toBe(false);
});
