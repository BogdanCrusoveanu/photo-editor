import { expect, test } from 'vitest';
import { indexOfPlace, isSame, placeAt, placeOf, stepPlace } from './sortable.ts';

const keys = ['a', 'b', 'c', 'd', 'e'];
/** Rows of 10 px, from the top. */
const rows = keys.map((key, i) => ({ key, middle: i * 10 + 5 }));

test.each([
  [-100, 'a'],
  [4, 'a'],
  [6, 'c'],
  [16, 'c'],
  [24, 'c'],
  [26, 'd'],
  [44, 'e'],
  [46, null],
  [900, null]
])('a pointer at %d puts the second row above %s', (y, expected) => {
  expect(placeAt(rows, ['b'], y)).toBe(expected);
});

test('rows are the same only with the same keys in the same order', () => {
  expect(isSame(keys, [...keys])).toBe(true);
  expect(isSame(keys, keys.toReversed())).toBe(false);
  expect(isSame(keys, keys.slice(1))).toBe(false);
  expect(isSame(['a,b', 'c'], ['a', 'b,c'])).toBe(false);
});

test('a place is never above a row that moves along', () => {
  expect(placeAt(rows, ['b', 'd'], 26)).toBe('e');
  expect(placeAt(rows, ['d', 'e'], 26)).toBe(null);
});

test('lifted rows start where the one that was grabbed is', () => {
  expect(placeOf(keys, ['b'], 'b')).toBe('c');
  expect(placeOf(keys, ['b', 'd'], 'b')).toBe('c');
  expect(placeOf(keys, ['b', 'd'], 'd')).toBe('e');
  expect(placeOf(keys, ['e'], 'e')).toBe(null);
});

test('the index counts only the rows that stay', () => {
  expect(indexOfPlace(keys, ['b', 'd'], 'a')).toBe(0);
  expect(indexOfPlace(keys, ['b', 'd'], 'e')).toBe(2);
  expect(indexOfPlace(keys, ['b', 'd'], null)).toBe(3);
  expect(indexOfPlace(keys, ['b'], 'gone')).toBe(-1);
});

test('steps pass the rows that stay, one by one, and stop at both ends', () => {
  const moving = ['b', 'c'];
  const down = [placeOf(keys, moving, 'b')];
  for (let i = 0; i < 3; i++) down.push(stepPlace(keys, moving, down.at(-1)!, 1));
  expect(down).toEqual(['d', 'e', null, null]);
  expect(stepPlace(keys, moving, null, -1)).toBe('e');
  expect(stepPlace(keys, moving, 'd', -1)).toBe('a');
  expect(stepPlace(keys, moving, 'a', -1)).toBe('a');
  expect(stepPlace(keys, moving, 'd', -Infinity)).toBe('a');
  expect(stepPlace(keys, moving, 'd', Infinity)).toBe(null);
});
