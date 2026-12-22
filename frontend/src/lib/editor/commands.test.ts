import { expect, test } from 'vitest';
import { createDoc, createShape } from '#lib/doc/create.ts';
import { commands } from './commands.ts';
import { EditorStore } from './store.svelte.ts';

/** Back to front: a, b (locked), c, d (hidden). */
const open = () =>
  new EditorStore(
    createDoc({
      items: [
        createShape({ id: 'a' }),
        createShape({ id: 'b', lock: 'all' }),
        createShape({ id: 'c' }),
        createShape({ id: 'd', visible: false })
      ]
    })
  );

const order = (store: EditorStore) => store.doc.items.map((item) => item.id).join('');

test('every command is listed under its id', () => {
  for (const [key, command] of Object.entries(commands)) expect(command.id).toBe(key);
});

test('select all takes what can be selected on the canvas and is visible', () => {
  const store = open();
  commands.selectAll.run(store);
  expect(store.selection).toEqual(['a', 'c']);
  expect(commands.selectNone.isEnabled(store)).toBe(true);
  commands.selectNone.run(store);
  expect(store.selection).toEqual([]);
  expect(commands.selectNone.isEnabled(store)).toBe(false);
  expect(store.canUndo).toBe(false);
});

test('delete leaves locked items and is off when only those are selected', () => {
  const store = open();
  expect(commands.delete.isEnabled(store)).toBe(false);
  store.selection = ['b'];
  expect(commands.delete.isEnabled(store)).toBe(false);
  store.selection = ['a', 'b'];
  expect(commands.delete.isEnabled(store)).toBe(true);
  commands.delete.run(store);
  expect(order(store)).toBe('bcd');
  expect(store.selection).toEqual(['b']);
  expect(store.undoLabel).toBe('Delete');
});

test.each([
  ['forward', 'bacd'],
  ['toFront', 'bcda'],
  ['backward', 'abcd'],
  ['toBack', 'abcd']
] as const)('%s moves the selection', (name, expected) => {
  const store = open();
  store.selection = ['a'];
  const command = commands[name];
  expect(command.isEnabled(store)).toBe(expected !== 'abcd');
  command.run(store);
  expect(order(store)).toBe(expected);
  expect(store.canUndo).toBe(expected !== 'abcd');
});

test.each([
  ['backward', 'acbd'],
  ['toBack', 'cabd']
] as const)('%s moves an item that is not at the back', (name, expected) => {
  const store = open();
  store.selection = ['c'];
  expect(commands[name].isEnabled(store)).toBe(true);
  commands[name].run(store);
  expect(order(store)).toBe(expected);
});

test('undo and redo follow the history', () => {
  const store = open();
  expect(commands.undo.isEnabled(store)).toBe(false);
  store.selection = ['a'];
  commands.toFront.run(store);
  commands.undo.run(store);
  expect(order(store)).toBe('abcd');
  expect(commands.redo.isEnabled(store)).toBe(true);
  commands.redo.run(store);
  expect(order(store)).toBe('bcda');
});
