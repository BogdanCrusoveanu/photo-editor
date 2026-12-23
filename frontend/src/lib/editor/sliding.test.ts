import { expect, test } from 'vitest';
import { createDoc, createPhoto } from '#lib/doc/create.ts';
import { updateItems } from '#lib/doc/ops.ts';
import { resetPosition } from '#lib/doc/photos.ts';
import { sliding } from './sliding.ts';
import { EditorStore } from './store.svelte.ts';

const content = { assetId: 'x', fit: 'cover', zoom: 2, panX: 0, panY: 0 } as const;

function setup() {
  const store = new EditorStore(createDoc({ items: [createPhoto({ id: 'p', x: 0, content })] }));
  store.selection = ['p'];
  const slider = sliding(store, 'Slide', (doc, by) =>
    updateItems(doc, ['p'], (item) => ({ x: item.x + by }))
  );
  return { store, slider, x: () => store.doc.items[0]!.x };
}

test('one move of a slider is one undo step, and each step starts from before it', () => {
  const { store, slider, x } = setup();
  for (const by of [1, 5, 10]) slider.onpreview(by);
  slider.oncommit(10);
  slider.onpreview(3);
  slider.oncommit(3);
  expect(x()).toBe(13);
  expect(store.undoLabel).toBe('Slide');
  store.undo();
  expect(x()).toBe(10);
  store.undo();
  expect(x()).toBe(0);
  expect(store.canUndo).toBe(false);
});

test('a cancelled one leaves nothing', () => {
  const { store, slider } = setup();
  const { doc } = store;
  slider.onpreview(5);
  slider.oncancel();
  expect(store.doc).toBe(doc);
  expect([store.isChanging, store.canUndo]).toEqual([false, false]);
});

test('while a photo is adjusted, it is a part of that', () => {
  const { store, slider, x } = setup();
  store.adjustPhoto('p');
  slider.onpreview(5);
  slider.oncommit(5);
  slider.onpreview(1);
  slider.oncancel();
  expect(x()).toBe(5);
  store.change('Reset', (doc) => resetPosition(doc, 'p'));
  expect(store.adjusting).toBe('p');
  store.finish();
  expect(x()).toBe(5);
  expect(store.doc.items[0]).toMatchObject({ content: { zoom: 1 } });
  store.undo();
  expect(store.doc.items[0]).toMatchObject({ x: 0, content });
  expect(store.canUndo).toBe(false);
});
