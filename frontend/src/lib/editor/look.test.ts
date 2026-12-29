import { expect, test } from 'vitest';
import { createDoc, createPhoto } from '#lib/doc/create.ts';
import { commands } from './commands.ts';
import { EditorStore } from './store.svelte.ts';

test('the look of one photo is copied to several, as one step', () => {
  const source = createPhoto({ stroke: { width: 4, color: '#ffffff' } });
  const targets = [createPhoto(), createPhoto()];
  const store = new EditorStore(createDoc({ items: [source, ...targets] }));
  store.selection = [source.id];
  commands.copyLook.run(store);
  expect(commands.pasteLook.isEnabled(store)).toBe(false);

  store.selection = targets.map((item) => item.id);
  expect(commands.copyLook.isEnabled(store)).toBe(false);
  commands.pasteLook.run(store);
  expect(store.doc.items).toMatchObject([
    source,
    { stroke: source.stroke },
    { stroke: source.stroke }
  ]);
  store.undo();
  expect(store.doc.items.slice(1)).toEqual(targets);
});
