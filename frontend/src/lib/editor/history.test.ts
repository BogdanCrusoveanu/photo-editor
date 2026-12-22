import { describe, expect, test } from 'vitest';
import { createDoc } from '#lib/doc/create.ts';
import { History, type Entry } from './history.ts';

/** Documents are told apart by their width. */
const entry = (width: number): Entry => ({
  doc: createDoc({ width }),
  selection: [],
  label: `edit ${width}`
});

/** Undoes everything and lists the widths on the way back. */
function unwind(history: History) {
  const widths: number[] = [];
  let step;
  while ((step = history.undo(entry(0)))) widths.push(step.doc.width);
  return widths;
}

function clocked() {
  const clock = { time: 0 };
  return { clock, history: new History({ now: () => clock.time }) };
}

test('undo and redo hand the states back and forth with their labels', () => {
  const history = new History();
  const before = entry(1);
  const after = entry(2);
  history.push(before);
  expect(history.undoLabel).toBe('edit 1');
  expect(history.redoLabel).toBeUndefined();

  expect(history.undo(after)?.doc).toBe(before.doc);
  expect(history.undoLabel).toBeUndefined();
  expect(history.redoLabel).toBe('edit 1');

  expect(history.redo(before)?.doc).toBe(after.doc);
  expect(history.undoLabel).toBe('edit 1');
});

test('nothing to undo or redo', () => {
  const history = new History();
  expect(history.undo(entry(1))).toBeUndefined();
  expect(history.redo(entry(1))).toBeUndefined();
});

test('a new entry after undo clears redo', () => {
  const history = new History();
  history.push(entry(1));
  history.undo(entry(2));
  history.push(entry(1));
  expect(history.redoLabel).toBeUndefined();
  expect(history.redo(entry(3))).toBeUndefined();
});

test('entry 201 drops the oldest', () => {
  const history = new History();
  for (let n = 1; n <= 201; n++) history.push(entry(n));
  const widths = unwind(history);
  expect(widths).toHaveLength(200);
  expect(widths.at(-1)).toBe(2);
});

test('clear forgets both lists', () => {
  const history = new History();
  history.push(entry(1));
  history.push(entry(2));
  history.undo(entry(3));
  history.clear();
  expect(history.undoLabel).toBeUndefined();
  expect(history.redoLabel).toBeUndefined();
});

describe('coalescing', () => {
  test('the same key within 600 ms shares one entry, and each call restarts the time', () => {
    const { clock, history } = clocked();
    for (const [n, time] of [0, 600, 1200].entries()) {
      clock.time = time;
      history.push(entry(n + 1), 'nudge');
    }
    expect(unwind(history)).toEqual([1]);
  });

  test('not after 600 ms', () => {
    const { clock, history } = clocked();
    history.push(entry(1), 'nudge');
    clock.time = 601;
    history.push(entry(2), 'nudge');
    expect(unwind(history)).toEqual([2, 1]);
  });

  test('not with another key, without a key, or after an entry without one', () => {
    const { history } = clocked();
    history.push(entry(1), 'nudge');
    history.push(entry(2), 'width');
    history.push(entry(3));
    history.push(entry(4));
    history.push(entry(5), 'width');
    expect(unwind(history)).toEqual([5, 4, 3, 2, 1]);
  });

  test('not across undo or redo', () => {
    const { history } = clocked();
    history.push(entry(1), 'nudge');
    history.undo(entry(2));
    history.redo(entry(1));
    history.push(entry(2), 'nudge');
    expect(unwind(history)).toEqual([2, 1]);
  });
});
