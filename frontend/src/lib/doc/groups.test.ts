import { describe, expect, test } from 'vitest';
import { alignItems, distributeItems } from './align.ts';
import { createDoc, createShape } from './create.ts';
import { enteredGroup, group, ungroup, wholeGroup, withGroups } from './groups.ts';
import {
  duplicateItems,
  moveItems,
  pasteItems,
  removeItems,
  reorderItems,
  setLock
} from './ops.ts';
import type { DesignDoc } from './types.ts';

/** Items named by one letter each, from the back to the front, and those of `grouped` in a group. */
function docOf(names: string, ...grouped: string[]): DesignDoc {
  const items = [...names].map((id, i) => {
    const groupId = grouped.find((members) => members.includes(id)) ?? null;
    return createShape({ id, x: 100 + i * 100, y: 100, w: 50, h: 50, groupId });
  });
  return createDoc({ items });
}

/** `a[bc]d`: the order, with each group in brackets. */
function shown({ items }: DesignDoc) {
  return items
    .map(({ id, groupId }, i) => {
      const opens = groupId !== null && items[i - 1]?.groupId !== groupId;
      const closes = groupId !== null && items[i + 1]?.groupId !== groupId;
      return `${opens ? '[' : ''}${id}${closes ? ']' : ''}`;
    })
    .join('');
}

describe('group and ungroup', () => {
  test('members move together to the place of the front one', () => {
    expect(shown(group(docOf('abcde'), ['a', 'c']))).toBe('b[ac]de');
  });

  test('items leave their old group, and a group of one is dissolved', () => {
    expect(shown(group(docOf('abcd', 'ab'), ['b', 'd']))).toBe('ac[bd]');
    // The rest of the old group does not end up on both sides of the new one.
    expect(shown(group(docOf('abcde', 'abcd'), ['b', 'e']))).toBe('[acd][be]');
    expect(shown(group(docOf('abcde', 'abcd'), ['a', 'b']))).toBe('[ab][cd]e');
  });

  test('one item, or a group that there is already, changes nothing', () => {
    const doc = docOf('abc', 'ab');
    expect(group(doc, ['c'])).toBe(doc);
    expect(group(doc, ['b', 'a'])).toBe(doc);
  });

  test('ungroup clears the group and keeps the order', () => {
    const doc = docOf('abc', 'ab');
    expect(shown(ungroup(doc, 'ab'))).toBe('abc');
    expect(ungroup(doc, 'other')).toBe(doc);
  });

  test('a group, part of one, and the others', () => {
    const doc = docOf('abcd', 'abc');
    expect(withGroups(doc, ['b'])).toEqual(['b', 'a', 'c']);
    expect(wholeGroup(doc, ['c', 'a', 'b'])).toBe('abc');
    expect(wholeGroup(doc, ['a', 'b'])).toBeNull();
    expect(enteredGroup(doc, ['a', 'b'])).toBe('abc');
    expect(enteredGroup(doc, ['a', 'b', 'c'])).toBeNull();
    expect(enteredGroup(doc, ['a', 'd'])).toBeNull();
  });
});

describe('a group with one member left is dissolved', () => {
  test('after a delete', () => {
    expect(shown(removeItems(docOf('abc', 'ab'), ['a']))).toBe('bc');
  });

  test('not while a locked one stays with another', () => {
    const doc = setLock(docOf('abc', 'abc'), ['a', 'b'], 'position');
    expect(shown(removeItems(doc, ['a', 'b', 'c']))).toBe('[ab]');
  });
});

describe('members stay next to each other after every reorder', () => {
  const doc = docOf('abcdef', 'bcd');

  test.each([
    [['e'], 'backward', 'ae[bcd]f'],
    [['a'], 'forward', '[bcd]aef'],
    [['c'], 'forward', 'a[bdc]ef'],
    [['d'], 'forward', 'a[bcd]ef'],
    [['c'], 'front', 'a[bdc]ef'],
    [['c'], 'back', 'a[cbd]ef'],
    [['b', 'c', 'd'], 'front', 'aef[bcd]'],
    [['b', 'c', 'd'], 'backward', '[bcd]aef'],
    [['a', 'c'], 'forward', '[bdc]aef']
  ] as const)('%j %s', (ids, to, expected) => {
    expect(shown(reorderItems(doc, ids, to))).toBe(expected);
  });

  test('for every choice of items and every place', () => {
    const names = [...'abcdef'];
    const places = ['front', 'back', 'forward', 'backward', 0, 1, 2, 3, 4, 5, 6] as const;
    for (let bits = 1; bits < 1 << names.length; bits++) {
      const ids = names.filter((_, i) => bits & (1 << i));
      for (const to of places) {
        const next = reorderItems(docOf('abcdef', 'bc', 'de'), ids, to);
        expect(shown(next).match(/\[..\]/g), `${ids} to ${to}`).toHaveLength(2);
        expect(next.items).toHaveLength(6);
      }
    }
  });
});

describe('copies', () => {
  test('a duplicate or a paste of a group is a new group', () => {
    const doc = docOf('ab', 'ab');
    for (const result of [
      duplicateItems(doc, ['a', 'b'], () => ({})),
      pasteItems(doc, doc.items, () => ({}))
    ]) {
      const [, , first, second] = result.doc.items;
      expect(first!.groupId).toBe(second!.groupId);
      expect(first!.groupId).not.toBeNull();
      expect(first!.groupId).not.toBe('ab');
    }
  });
});

describe('a group is one', () => {
  test('a locked member stays in place when the group moves', () => {
    const doc = setLock(docOf('ab', 'ab'), ['a'], 'position');
    expect(moveItems(doc, ['a', 'b'], 10, 0).items.map((item) => item.x)).toEqual([100, 210]);
  });

  test('aligning keeps its arrangement', () => {
    const doc = docOf('ab', 'ab');
    expect(alignItems(doc, ['a', 'b'], 'left').items.map((item) => item.x)).toEqual([25, 125]);
  });
});

test('spacing out takes a group as one box', () => {
  const doc = docOf('abcd', 'bc');
  // Wider on the right, so that there is something to even out.
  const items = doc.items.map((item) => (item.id === 'd' ? { ...item, x: 600 } : item));
  const next = distributeItems({ ...doc, items }, ['a', 'b', 'c', 'd'], 'x');
  expect(next.items.map((item) => item.x)).toEqual([100, 300, 400, 600]);
});

test('an unknown id does not make a whole group a new one', () => {
  const doc = docOf('ab', 'ab');
  expect(group(doc, ['a', 'b', 'gone'])).toBe(doc);
});
