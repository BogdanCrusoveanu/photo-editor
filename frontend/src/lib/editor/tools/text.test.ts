// Text in the store: typing as one step, and the height that follows from it.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDoc, createText } from '#lib/doc/create.ts';
import { setFont, setText, setTextStyle } from '#lib/doc/textItems.ts';
import type { TextItem } from '#lib/doc/types.ts';
import { EditorStore } from '../store.svelte.ts';
import { addText, fitTexts } from './text.ts';

/** Whether the fonts of the fake browser are there, and what waits for them. */
let ready = true;
let waiting: (() => void)[] = [];
const arrive = () => waiting.splice(0).forEach((resolve) => resolve());

beforeEach(() => {
  ready = true;
  waiting = [];
  const context = {
    font: '',
    measureText: (line: string) => ({ width: line.length * 10 })
  };
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => context }),
    fonts: {
      check: () => ready,
      load: () => new Promise<void>((resolve) => waiting.push(resolve))
    }
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const sample = () =>
  createText({ id: 't', x: 100, y: 100, w: 100, h: 20, size: 20, lineHeight: 1, text: 'a' });

function open(items = [sample()]) {
  const store = new EditorStore(createDoc({ items }));
  fitTexts(store);
  return store;
}

const item = (store: EditorStore) => store.doc.items[0] as TextItem;

describe('typing', () => {
  test('a new text is typed in as part of adding it', () => {
    const store = open([]);
    addText(store, { x: 500, y: 500 });
    const id = store.editing!;
    expect(store.selection).toEqual([id]);
    store.change('Edit text', (doc) => setText(doc, id, 'Hello'));
    store.finish();
    expect(store.editing).toBeNull();
    expect(item(store).text).toBe('Hello');
    store.undo();
    expect(store.doc.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  test('a new text that is left empty leaves no step behind', () => {
    const store = open([]);
    addText(store, { x: 500, y: 500 });
    const id = store.editing!;
    store.change('Edit text', (doc) => setText(doc, id, '  '));
    store.finish();
    expect(store.doc.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  test('a session is one step, and the height follows the lines', () => {
    const store = open();
    store.editText('t');
    store.change('Edit text', (doc) => setText(doc, 't', 'a\nb'));
    store.change('Edit text', (doc) => setText(doc, 't', 'a\nb\nc'));
    expect(item(store)).toMatchObject({ h: 60, y: 120 });
    store.finish();
    store.undo();
    expect(item(store)).toMatchObject({ text: 'a', h: 20, y: 100 });
    expect(store.canUndo).toBe(false);
  });

  test('a text that is emptied is removed, and undo brings it back', () => {
    const store = open();
    store.editText('t');
    store.change('Edit text', (doc) => setText(doc, 't', ''));
    store.finish();
    expect(store.doc.items).toEqual([]);
    store.undo();
    expect(item(store).text).toBe('a');
  });
});

describe('fitting', () => {
  test('any edit of a text gives it its height, as part of that step', () => {
    const store = open();
    store.commit('Change size', (doc) => setTextStyle(doc, ['t'], { size: 40 }));
    expect(item(store).h).toBe(40);
    store.undo();
    expect(item(store).h).toBe(20);
  });

  test('a font that is on its way is fitted when it arrives, without a step', async () => {
    const store = open();
    ready = false;
    store.commit('Change font', (doc) =>
      setFont(doc, ['t'], { source: 'builtin', family: 'Lora' })
    );
    store.commit('Change size', (doc) => setTextStyle(doc, ['t'], { size: 40 }));
    expect(item(store).h).toBe(20);
    ready = true;
    arrive();
    await Promise.resolve();
    await Promise.resolve();
    expect(item(store).h).toBe(40);
    store.undo();
    store.undo();
    expect(store.canUndo).toBe(false);
  });
});
