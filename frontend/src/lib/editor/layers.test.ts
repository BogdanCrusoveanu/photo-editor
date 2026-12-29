import { describe, expect, test } from 'vitest';
import { createDoc, createShape } from '#lib/doc/create.ts';
import { itemsAt } from '#lib/doc/pick.ts';
import { layerRows, moveLayers, pickLayer } from './layers.ts';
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

function move(doc: ReturnType<typeof openDoc>, keys: string[], index: number) {
  return moveLayers(doc, layerRows(doc, new Set()), keys, index);
}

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
    expect(shown(move(openDoc(), ids, index))).toBe(expected);
  });

  test('changes what covers what, and is one undo step', () => {
    const store = new EditorStore(openDoc());
    const front = () => itemsAt(store.doc, { x: 500, y: 500 })[0]!.id;
    expect(front()).toBe('a');
    store.commit('Reorder', (doc) => move(doc, ['d', 'e'], 0));
    expect(front()).toBe('d');
    store.undo();
    expect(front()).toBe('a');
    expect(store.canUndo).toBe(false);
  });

  test('to where they are changes nothing', () => {
    const doc = openDoc();
    expect(move(doc, ['b', 'c'], 1)).toBe(doc);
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

describe('rows of groups', () => {
  /** From the front: a, the group g of b, c and d, then e. */
  const grouped = () => {
    const doc = openDoc();
    const items = doc.items.map((item) =>
      'bcd'.includes(item.id) ? { ...item, groupId: 'g' } : item
    );
    return { ...doc, items };
  };
  const keys = (open: string[]) => layerRows(grouped(), new Set(open)).map((row) => row.key);
  const moveOpen = (lifted: string[], index: number) => {
    const doc = grouped();
    return shown(moveLayers(doc, layerRows(doc, new Set(['g'])), lifted, index));
  };

  test('a group is one row, with its members below it when open', () => {
    expect(keys([])).toEqual(['a', 'g', 'e']);
    expect(keys(['g'])).toEqual(['a', 'g', 'b', 'c', 'd', 'e']);
  });

  test('moving the row of a group moves all members', () => {
    const doc = grouped();
    const rows = layerRows(doc, new Set());
    expect(shown(moveLayers(doc, rows, ['g'], 0))).toBe('bcdae');
    expect(shown(moveLayers(doc, rows, ['g'], 2))).toBe('aebcd');
    // Lifted with the members that it shows.
    expect(moveOpen(['g', 'b', 'c', 'd'], 0)).toBe('bcdae');
  });

  test('a row beside a group goes past all of it', () => {
    // Into the group, from above and from below.
    expect(moveOpen(['a'], 2)).toBe('bcdae');
    expect(moveOpen(['e'], 3)).toBe('aebcd');
  });

  test('a member stays in its group', () => {
    expect(moveOpen(['d'], 2)).toBe('adbce');
    expect(moveOpen(['b'], 0)).toBe('abcde');
    expect(moveOpen(['b'], 5)).toBe('acdbe');
  });

  test('picking the row of a group picks its members', () => {
    const idsOf = (row: string) => (row === 'g' ? ['b', 'c', 'd'] : [row]);
    const pick = (selection: string[], anchor: string | null, id: string, how: typeof click) =>
      pickLayer(['a', 'g', 'e'], { selection, anchor }, id, how, idsOf);
    expect(pick([], null, 'g', click).selection).toEqual(['b', 'c', 'd']);
    expect(pick(['a'], 'a', 'g', mod).selection).toEqual(['a', 'b', 'c', 'd']);
    expect(pick(['a', 'b', 'c', 'd'], 'g', 'g', mod).selection).toEqual(['a']);
    expect(pick(['a'], 'a', 'e', shift).selection).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
