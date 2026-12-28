import { expect, test } from 'vitest';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import { shapeChoice } from '#lib/doc/presets.ts';
import { setDesignShape } from '#lib/doc/resizeDoc.ts';
import { EditorStore } from './store.svelte.ts';

test('rectangle to circle and undo restores size, shape and items exactly', () => {
  const doc = createDoc({
    width: 1600,
    height: 900,
    items: [createPhoto({ x: 800, y: 450, w: 1600, h: 900 }), createShape({ x: 100, lock: 'all' })]
  });
  const store = new EditorStore(doc);
  store.commit('Change shape', (d) => setDesignShape(d, shapeChoice('circle'), 'scale'));
  expect(store.doc).toMatchObject({ width: 900, height: 900, shape: { kind: 'ellipse' } });
  expect(store.doc.items).not.toEqual(doc.items);
  store.undo();
  expect(store.doc).toBe(doc);
});
