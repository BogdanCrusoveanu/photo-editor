import { describe, expect, test } from 'vitest';
import { createDoc, createShape } from '#lib/doc/create.ts';
import { itemsAt } from '#lib/doc/pick.ts';
import { moveLayers, pickLayer } from './layers.ts';
import { EditorStore } from './store.svelte.ts';

/** From the front to the back, as the panel shows them. */
const rows = ['a', 'b', 'c', 'd', 'e'];
const click = { range: false, toggle: false };
const shift = { range: true, toggle: false };
const mod = { range: false, toggle: true };

const openDoc = () =>
  createDoc({ items: rows.toReversed().map((id) => createShape({ id, x: 500, y: 500 })) });
const shown = (doc: ReturnType<typeof openDoc>) =>
  doc.items
    .map((item) => item.id)
    .reverse()
    .join('');

describe('moving rows', () => {
  test.each([
    [['c'], 0, 'cabde'],
    [['c'], 1, 'acbde'],
    [['c'], 2, 'abcde'],
    [['c'], 4, 'abdec'],
    [['b', 'd'], 0, 'bdace'],
    [['d', 'b'], 2, 'acbde'],
    [['b', 'd'], 3, 'acebd']
  ])('%j to place %d', (ids, index, expected) => {
    expect(shown(moveLayers(openDoc(), ids, index))).toBe(expected);
  });

  test('changes what covers what, and is one undo step', () => {
    const store = new EditorStore(openDoc());
    const front = () => itemsAt(store.doc, { x: 500, y: 500 })[0]!.id;
    expect(front()).toBe('a');
    store.commit('Reorder', (doc) => moveLayers(doc, ['d', 'e'], 0));
    expect(front()).toBe('d');
    store.undo();
    expect(front()).toBe('a');
    expect(store.canUndo).toBe(false);
  });

  test('to where they are changes nothing', () => {
    const doc = openDoc();
    expect(moveLayers(doc, ['b', 'c'], 1)).toBe(doc);
  });
});

describe('picking rows', () => {
  const pick = (selection: string[], anchor: string | null, id: string, keys: typeof click) =>
    pickLayer(rows, { selection, anchor }, id, keys);

  test('a click selects one', () => {
    expect(pick(['a', 'b'], 'a', 'c', click)).toEqual({ selection: ['c'], anchor: 'c' });
  });

  test('Mod adds one, and takes it out again', () => {
    expect(pick(['a'], 'a', 'c', mod)).toEqual({ selection: ['a', 'c'], anchor: 'c' });
    expect(pick(['a', 'c'], 'c', 'a', mod)).toEqual({ selection: ['c'], anchor: 'a' });
  });

  test('Shift selects from the last one that was picked, in both directions', () => {
    expect(pick(['c'], 'c', 'e', shift)).toEqual({ selection: ['c', 'd', 'e'], anchor: 'c' });
    expect(pick(['c', 'd', 'e'], 'c', 'a', shift)).toEqual({
      selection: ['c', 'b', 'a'],
      anchor: 'c'
    });
  });

  test('Shift starts from what the canvas has selected since, or from the row itself', () => {
    expect(pick(['d'], 'a', 'b', shift)).toEqual({ selection: ['d', 'c', 'b'], anchor: 'd' });
    expect(pick([], 'a', 'b', shift)).toEqual({ selection: ['b'], anchor: 'b' });
  });

  test('Shift and Mod add a range', () => {
    const keys = { range: true, toggle: true };
    expect(pick(['a', 'c'], 'c', 'd', keys)).toEqual({ selection: ['a', 'c', 'd'], anchor: 'c' });
  });
});
