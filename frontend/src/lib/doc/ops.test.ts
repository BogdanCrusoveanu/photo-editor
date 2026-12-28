import { describe, expect, test } from 'vitest';
import { createDoc, createPhoto, createShape, createText } from './create.ts';
import {
  addItems,
  areLocked,
  canDelete,
  canEdit,
  canSelectOnCanvas,
  canTransform,
  duplicateItems,
  pasteItems,
  moveItems,
  removeItems,
  renameItem,
  reorderItems,
  resizeItem,
  setLock,
  setVisible,
  toggleLock,
  updateItems
} from './ops.ts';
import type { DesignDoc, Lock } from './types.ts';

/** Three items, back to front: a, b, c. The lock is that of `b`. */
const sample = (lock: Lock = 'none') =>
  createDoc({
    items: [
      createPhoto({ id: 'a' }),
      createShape({ id: 'b', lock, x: 10, y: 20 }),
      createText({ id: 'c' })
    ]
  });

const order = (doc: DesignDoc) => doc.items.map((item) => item.id).join('');
const item = (doc: DesignDoc, id: string) => doc.items.find((i) => i.id === id)!;

/** The items with these ids changed, all others are the very same objects. */
function expectOnlyChanged(before: DesignDoc, after: DesignDoc, ids: string[]) {
  expect(after).not.toBe(before);
  for (const old of before.items) {
    if (ids.includes(old.id)) expect(item(after, old.id)).not.toBe(old);
    else expect(item(after, old.id)).toBe(old);
  }
}

// One block for each row of the lock table.
describe.each<[Lock]>([['none'], ['position'], ['all']])('lock %s', (lock) => {
  const doc = sample(lock);
  const b = item(doc, 'b');

  test('select on the canvas', () => {
    expect(canSelectOnCanvas(b)).toBe(lock !== 'all');
  });

  test('move, resize, rotate', () => {
    const free = lock === 'none';
    expect(canTransform(b)).toBe(free);
    for (const edit of [
      moveItems(doc, ['b'], 5, 0),
      resizeItem(doc, 'b', { w: 50, h: 60 }),
      updateItems(doc, ['b'], { rotation: 30 })
    ]) {
      expect(edit === doc).toBe(!free);
    }
  });

  test('change photo, fit, colour, text, opacity', () => {
    const allowed = lock !== 'all';
    expect(canEdit(b)).toBe(allowed);
    const faded = updateItems(doc, ['b'], { opacity: 0.5 });
    expect(item(faded, 'b').opacity).toBe(allowed ? 0.5 : 1);
  });

  test('reorder, rename, hide', () => {
    expect(order(reorderItems(doc, ['b'], 'front'))).toBe('acb');
    expect(item(renameItem(doc, 'b', 'New'), 'b').name).toBe('New');
    expect(item(setVisible(doc, ['b'], false), 'b').visible).toBe(false);
  });

  test('delete', () => {
    expect(canDelete(b)).toBe(lock === 'none');
    expect(order(removeItems(doc, ['b']))).toBe(lock === 'none' ? 'ac' : 'abc');
  });

  test('unlock', () => {
    expect(item(setLock(doc, ['b'], 'none'), 'b').lock).toBe('none');
  });
});

describe('a mixed selection', () => {
  test.each<[Lock]>([['position'], ['all']])('leaves the %s one alone', (lock) => {
    const doc = sample(lock);
    const moved = moveItems(doc, ['a', 'b', 'c'], 5, 5);
    expectOnlyChanged(doc, moved, ['a', 'c']);
    expect(order(removeItems(doc, ['a', 'b', 'c']))).toBe('b');
  });

  test('takes of one patch what each lock allows', () => {
    const doc = sample('position');
    const after = updateItems(doc, ['b'], { x: 99, opacity: 0.5 });
    expect(item(after, 'b')).toMatchObject({ x: 10, opacity: 0.5 });
  });
});

describe('the lock button', () => {
  const mixed = createDoc({
    items: [
      createPhoto({ id: 'a' }),
      createShape({ id: 'b', lock: 'position' }),
      createText({ id: 'c', lock: 'all' })
    ]
  });
  const locks = (doc: DesignDoc) => doc.items.map((item) => item.lock);

  test('locks what is free first, then unlocks everything', () => {
    const ids = ['a', 'b', 'c'];
    const locked = toggleLock(mixed, ids);
    // A full lock does not become a weaker one.
    expect(locks(locked)).toEqual(['position', 'position', 'all']);
    expectOnlyChanged(mixed, locked, ['a']);
    expect(areLocked(mixed, ids)).toBe(false);
    expect(areLocked(locked, ids)).toBe(true);
    expect(locks(toggleLock(locked, ids))).toEqual(['none', 'none', 'none']);
  });

  test('looks only at the items it is for', () => {
    expect(locks(toggleLock(mixed, ['b']))).toEqual(['none', 'none', 'all']);
    // Nothing is not locked, and there is nothing to change.
    for (const none of [[], ['z']]) {
      expect(areLocked(mixed, none)).toBe(false);
      expect(toggleLock(mixed, none)).toBe(mixed);
    }
  });
});

describe('edits', () => {
  const doc = sample();

  test.each<[string, (d: DesignDoc) => DesignDoc, string[]]>([
    ['update', (d) => updateItems(d, ['b'], { opacity: 0.5 }), ['b']],
    ['move', (d) => moveItems(d, ['a', 'c'], 1, 0), ['a', 'c']],
    ['resize', (d) => resizeItem(d, 'b', { w: 10, h: 10, x: 0, y: 0 }), ['b']],
    ['set lock', (d) => setLock(d, ['c'], 'all'), ['c']],
    ['hide', (d) => setVisible(d, ['c'], false), ['c']],
    ['rename', (d) => renameItem(d, 'a', 'Sea'), ['a']],
    ['reorder', (d) => reorderItems(d, ['a'], 'front'), []],
    ['add', (d) => addItems(d, [createShape()]), []]
  ])('%s keeps the other items', (_, edit, changed) => {
    expectOnlyChanged(doc, edit(doc), changed);
  });

  test('remove keeps the other items', () => {
    const after = removeItems(doc, ['b']);
    expect(after.items).toHaveLength(2);
    expect(after.items[0]).toBe(doc.items[0]);
    expect(after.items[1]).toBe(doc.items[2]);
  });

  test.each<[string, (d: DesignDoc) => DesignDoc]>([
    ['adding nothing', (d) => addItems(d, [])],
    ['adding at no index', (d) => addItems(d, [createShape()], NaN)],
    ['removing an unknown id', (d) => removeItems(d, ['z'])],
    ['updating to the same values', (d) => updateItems(d, ['a'], { opacity: 1 })],
    [
      'updating to an equal object',
      (d) =>
        updateItems(d, ['a'], {
          adjust: { brightness: 0, contrast: 0, saturation: 0, warmth: 0 }
        })
    ],
    ['a key the kind does not have', (d) => updateItems(d, ['a'], { text: 'Hi' })],
    ['a value that is not a number', (d) => updateItems(d, ['a'], { x: NaN })],
    ['moving by nothing', (d) => moveItems(d, ['a'], 0, 0)],
    ['resizing to the same size', (d) => resizeItem(d, 'b', { w: 300, h: 300 })],
    ['turning a full circle', (d) => updateItems(d, ['a'], { rotation: 360 })],
    ['the same lock', (d) => setLock(d, ['a'], 'none')],
    ['showing what is visible', (d) => setVisible(d, ['a'], true)],
    ['the same name', (d) => renameItem(d, 'a', ' Photo ')],
    ['an empty name', (d) => renameItem(d, 'a', '  ')],
    ['the front item to the front', (d) => reorderItems(d, ['c'], 'front')],
    ['the front item forward', (d) => reorderItems(d, ['c'], 'forward')],
    ['the back item backward', (d) => reorderItems(d, ['a'], 'backward')],
    ['a drop where it was', (d) => reorderItems(d, ['b'], 1)]
  ])('%s returns the same document', (_, edit) => {
    expect(edit(doc)).toBe(doc);
  });

  test('keeps values inside their limits', () => {
    const after = updateItems(doc, ['a'], { w: 1, h: -5, rotation: 270, opacity: 2 });
    expect(item(after, 'a')).toMatchObject({ w: 4, h: 4, rotation: -90, opacity: 1 });
  });

  test('cuts a long name', () => {
    const named = (name: string) => item(renameItem(doc, 'a', name), 'a').name;
    expect(named(` ${'x'.repeat(120)} `)).toBe('x'.repeat(120));
    expect(named('x'.repeat(121))).toBe('x'.repeat(120));
    expect(named(`${'x'.repeat(119)} yz`)).toBe('x'.repeat(119));
    // As on the server, an emoji is one character.
    expect(named('🌲'.repeat(120))).toBe('🌲'.repeat(120));
    expect(named('🌲'.repeat(121))).toBe('🌲'.repeat(120));
  });

  test('keeps text numbers inside their limits', () => {
    const after = updateItems(doc, ['c'], { size: 0, weight: 5000, lineHeight: 0 });
    expect(item(after, 'c')).toMatchObject({ size: 4, weight: 900, lineHeight: 1.2 });
  });

  test('flips an item whose position is locked', () => {
    const after = updateItems(sample('position'), ['b'], { flipX: true, flipY: true });
    expect(item(after, 'b')).toMatchObject({ flipX: true, flipY: true });
  });

  test('takes a place outside the list as its nearest end', () => {
    expect(order(addItems(doc, [createShape({ id: 'd' })], -1))).toBe('dabc');
    expect(reorderItems(doc, ['b'], NaN)).toBe(doc);
  });

  test('does not change the id, kind or lock', () => {
    const patch = { id: 'z', kind: 'text', lock: 'all' } as object;
    expect(updateItems(doc, ['a'], patch)).toBe(doc);
  });

  test('adds in front or at a place', () => {
    const added = createShape({ id: 'd' });
    expect(order(addItems(doc, [added]))).toBe('abcd');
    expect(order(addItems(doc, [added], 1))).toBe('adbc');
  });
});

describe('reorder', () => {
  const doc = createDoc({ items: ['a', 'b', 'c', 'd', 'e'].map((id) => createShape({ id })) });

  test.each<[string[], Parameters<typeof reorderItems>[2], string]>([
    [['b', 'd'], 'front', 'acebd'],
    [['b', 'd'], 'back', 'bdace'],
    [['b', 'd'], 'forward', 'acbed'],
    [['b', 'd'], 'backward', 'badce'],
    [['b', 'c'], 'forward', 'adbce'],
    [['d', 'e'], 'forward', 'abcde'],
    [['e', 'a'], 2, 'bcaed']
  ])('%j to %s', (ids, to, expected) => {
    expect(order(reorderItems(doc, ids, to))).toBe(expected);
  });
});

describe('gestures', () => {
  test('keep positions, sizes and angles to 0.01', () => {
    const doc = createDoc({ items: [createShape()] });
    const id = doc.items[0]!.id;
    const next = updateItems(doc, [id], {
      x: 1 / 3,
      y: -2 / 3,
      w: 10.006,
      h: 1,
      rotation: 30.0049
    });
    expect(next.items[0]).toMatchObject({ x: 0.33, y: -0.67, w: 10.01, h: 4, rotation: 30 });
    const same = updateItems(next, [id], { x: 0.333, w: Number.NaN, h: Number.POSITIVE_INFINITY });
    expect(same).toBe(next);
  });

  test('duplicates above the topmost original, unlocked and in a group of their own', () => {
    const doc = createDoc({
      items: [
        createShape({ groupId: 'g', lock: 'position' }),
        createShape({ groupId: 'g' }),
        createShape()
      ]
    });
    const [a, b, c] = doc.items;
    const result = duplicateItems(doc, [a!.id, b!.id], (item) => ({ x: item.x + 5 }));
    const items = result.doc.items;
    expect(items.map((item) => item.id)).toEqual([a!.id, b!.id, ...result.ids, c!.id]);
    expect(items[2]).toMatchObject({ x: 5, y: 0, lock: 'none' });
    expect(items[2]!.groupId).toBe(items[3]!.groupId);
    expect(items[2]!.groupId).not.toBe('g');
    expect(duplicateItems(doc, [], () => ({})).doc).toBe(doc);
  });

  test('pastes items of another design on top, in a group of their own', () => {
    const doc = createDoc({ items: [createShape()] });
    const copied = [createShape({ groupId: 'g' }), createShape({ groupId: 'g', lock: 'all' })];
    const result = pasteItems(doc, copied, () => ({ x: 7 }));
    const [, first, second] = result.doc.items;
    expect(result.ids).toEqual([first!.id, second!.id]);
    expect(second).toMatchObject({ x: 7, lock: 'none', groupId: first!.groupId });
    expect(first!.groupId).not.toBe('g');
  });

  test('a copy of one group member is in no group, and does not split the group', () => {
    const doc = createDoc({
      items: [createShape({ groupId: 'g' }), createShape({ groupId: 'g' })]
    });
    const [a, b] = doc.items;
    const result = duplicateItems(doc, [a!.id], () => ({}));
    expect(result.doc.items.map((item) => item.id)).toEqual([a!.id, b!.id, ...result.ids]);
    expect(result.doc.items[2]!.groupId).toBeNull();
  });
});
