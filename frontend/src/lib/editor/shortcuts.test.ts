import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDoc, createPhoto, createShape } from '#lib/doc/create.ts';
import { commands, type Shell } from './commands.ts';
import {
  formatKeys,
  Keyboard,
  keysOf,
  matchShortcut,
  searchShortcuts,
  shortcutGroups,
  type Platform
} from './shortcuts.ts';
import { EditorStore } from './store.svelte.ts';

type Press = Partial<KeyboardEvent>;

/** An element that matches one of the selectors that the shortcuts ask for. */
const inside = (selector: string) =>
  ({
    closest: (asked: string) => (asked.split(', ').includes(selector) ? {} : null)
  }) as unknown as EventTarget;

const event = (press: Press) => ({
  key: '',
  code: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
  target: null,
  ...press
});

const match = (press: Press, platform: Platform = 'other') =>
  matchShortcut(event(press), platform)?.command;

const ctrl = (key: string, code: string, more: Press = {}) =>
  match({ key, code, ctrlKey: true, ...more });

const all = shortcutGroups.flatMap((group) => group.shortcuts);

describe('the table', () => {
  test('uses no combination twice', () => {
    const keys = all.flatMap((shortcut) => shortcut.keys);
    expect(keys.filter((each, i) => keys.indexOf(each) !== i)).toEqual([]);
  });

  test('has an existing command in every entry, and keys for it', () => {
    for (const { command, keys } of all) {
      expect(commands).toHaveProperty(command);
      expect(keys.length).toBeGreaterThan(0);
    }
  });

  test('leaves alone what browsers keep', () => {
    const keys = all.flatMap((shortcut) => shortcut.keys);
    for (const kept of ['Mod+N', 'Mod+T', 'Mod+W', 'Mod+L']) expect(keys).not.toContain(kept);
  });

  test('can be reached with a key press in every entry', () => {
    const codes: Record<string, string> = {
      '[': 'BracketLeft',
      ']': 'BracketRight',
      '1': 'Digit1'
    };
    for (const shortcut of all) {
      for (const keys of shortcut.keys) {
        const reached = shortcut.native ? null : shortcut;
        const parts = keys.split('+');
        const name = parts.at(-1)!;
        const press = {
          key: name === 'Space' ? ' ' : name,
          code: codes[name] ?? '',
          shiftKey: parts.includes('Shift')
        };
        const mod = parts.includes('Mod');
        expect(matchShortcut(event({ ...press, ctrlKey: mod }), 'other')).toBe(reached);
        expect(matchShortcut(event({ ...press, metaKey: mod }), 'mac')).toBe(reached);
      }
    }
  });
});

describe('matching', () => {
  test('Mod is Ctrl on Windows and Cmd on macOS, and never the other one', () => {
    const z = { key: 'z', code: 'KeyZ' };
    expect(match({ ...z, ctrlKey: true }, 'other')).toBe('undo');
    expect(match({ ...z, metaKey: true }, 'mac')).toBe('undo');
    expect(match({ ...z, metaKey: true }, 'other')).toBeUndefined();
    expect(match({ ...z, ctrlKey: true }, 'mac')).toBeUndefined();
    expect(match(z)).toBeUndefined();
    expect(match({ key: 'v', code: 'KeyV' })).toBe('selectTool');
    expect(ctrl('v', 'KeyV')).toBeUndefined();
  });

  test('Caps Lock changes nothing', () => {
    expect(ctrl('Z', 'KeyZ')).toBe('undo');
    expect(ctrl('z', 'KeyZ', { shiftKey: true })).toBe('redo');
    expect(ctrl('Z', 'KeyZ', { shiftKey: true })).toBe('redo');
    expect(match({ key: 'H', code: 'KeyH' })).toBe('handTool');
  });

  test('letters are where the layout has them', () => {
    // German: Z and Y have changed places.
    expect(ctrl('z', 'KeyY')).toBe('undo');
    expect(ctrl('y', 'KeyZ')).toBe('redo');
    // Russian and Greek have no Latin letters, so the place decides.
    expect(ctrl('я', 'KeyZ')).toBe('undo');
    expect(ctrl('Ζ', 'KeyZ', { shiftKey: true })).toBe('redo');
  });

  test('brackets work where their keys produce letters', () => {
    // Romanian and German.
    expect(ctrl('ă', 'BracketLeft')).toBe('backward');
    expect(ctrl('î', 'BracketRight')).toBe('forward');
    expect(ctrl('Ü', 'BracketLeft', { shiftKey: true })).toBe('toBack');
    // American, where Shift makes another character of them.
    expect(ctrl('}', 'BracketRight', { shiftKey: true })).toBe('toFront');
    // AltGr+8 types a bracket in German, with Ctrl and Alt both down.
    expect(ctrl('[', 'Digit8', { altKey: true })).toBeUndefined();
  });

  test('digits work where their keys produce something else', () => {
    expect(ctrl('à', 'Digit0')).toBe('zoomFull');
    expect(ctrl('0', 'Numpad0')).toBe('zoomFull');
    expect(match({ key: '!', code: 'Digit1', shiftKey: true })).toBe('zoomFit');
    // Swiss: Shift+1 types a plus.
    expect(match({ key: '+', code: 'Digit1', shiftKey: true })).toBe('zoomFit');
    expect(match({ key: '1', code: 'Digit1' })).toBeUndefined();
  });

  test('plus, minus and question mark count as typed, with Shift or without', () => {
    expect(ctrl('=', 'Equal')).toBe('zoomIn');
    expect(ctrl('+', 'Equal', { shiftKey: true })).toBe('zoomIn');
    // German has the plus where others have a bracket.
    expect(ctrl('+', 'BracketRight')).toBe('zoomIn');
    expect(ctrl('-', 'Slash')).toBe('zoomOut');
    expect(match({ key: '?', code: 'Slash', shiftKey: true })).toBe('showShortcuts');
    expect(match({ key: '?', code: 'KeyW' })).toBe('showShortcuts');
  });

  test('nothing runs while typing in a field, except Escape', () => {
    const editable = '[contenteditable]:not([contenteditable="false"])';
    for (const field of ['input:not([type="range"])', 'textarea', 'select', editable]) {
      const target = inside(field);
      expect(ctrl('z', 'KeyZ', { target })).toBeUndefined();
      expect(match({ key: 'v', code: 'KeyV', target })).toBeUndefined();
      expect(match({ key: 'Backspace', code: 'Backspace', target })).toBeUndefined();
      expect(match({ key: ' ', code: 'Space', target })).toBeUndefined();
      expect(match({ key: 'Escape', code: 'Escape', target })).toBe('selectNone');
      expect(match({ key: 'Escape', code: 'Escape', target, isComposing: true })).toBeUndefined();
    }
  });

  test('an open dialog or menu keeps all keys', () => {
    for (const role of ['dialog', 'alertdialog', 'menu', 'listbox']) {
      const target = inside(`[role="${role}"]`);
      expect(ctrl('z', 'KeyZ', { target })).toBeUndefined();
      expect(match({ key: 'Escape', code: 'Escape', target })).toBeUndefined();
    }
  });

  test('a closed list of choices keeps letters', () => {
    const list = inside('[role="combobox"]');
    expect(match({ key: 'h', code: 'KeyH', target: list })).toBeUndefined();
    expect(ctrl('z', 'KeyZ', { target: list })).toBe('undo');
  });
});

describe('showing the keys', () => {
  test.each([
    ['Mod+Shift+Z', 'Ctrl+Shift+Z', '⇧⌘Z'],
    ['Mod+=', 'Ctrl+=', '⌘='],
    ['Shift+ArrowLeft', 'Shift+←', '⇧←'],
    ['Escape', 'Esc', 'Esc'],
    ['Backspace', 'Backspace', '⌫']
  ])('%s', (keys, other, mac) => {
    expect(formatKeys(keys, 'other')).toBe(other);
    expect(formatKeys(keys, 'mac')).toBe(mac);
  });

  test('a tooltip has the first keys of its command', () => {
    expect(keysOf('redo', 'other')).toBe('Ctrl+Shift+Z');
    expect(keysOf('handTool', 'mac')).toBe('H');
  });

  test('the help lists every combination once', () => {
    const shown = searchShortcuts('', 'other').flatMap(({ rows }) => rows.flatMap((r) => r.keys));
    expect(shown.length).toBe(all.flatMap((shortcut) => shortcut.keys).length);
    expect(new Set(shown).size).toBe(shown.length);
  });

  test('directions share a row, and a held key has its own', () => {
    const rows = searchShortcuts('', 'other').flatMap((group) => group.rows);
    expect(rows).toContainEqual({ label: 'Move by 1 px', keys: ['←', '→', '↑', '↓'] });
    expect(rows).toContainEqual({ label: 'Hold for the hand tool', keys: ['Space'] });
  });

  test('the search looks at names, keys and groups', () => {
    const labels = (query: string, platform: Platform = 'other') =>
      searchShortcuts(query, platform).flatMap(({ rows }) => rows.map(({ label }) => label));
    expect(labels('zoom IN')).toEqual(['Zoom in']);
    expect(labels(' ctrl+z ')).toEqual(['Undo']);
    expect(labels('⌘d', 'mac')).toEqual(['Duplicate']);
    // Symbols can be found by the names of their keys.
    expect(labels('cmd+d', 'mac')).toEqual(['Duplicate']);
    expect(labels('backspace', 'mac')).toEqual(['Delete']);
    expect(labels('shift arrow', 'mac')).toEqual(['Move by 10 px']);
    expect(labels('cmd')).toEqual([]);
    expect(labels('tools')).toEqual([
      'Select tool',
      'Hand tool',
      'Hold for the hand tool',
      'Shape tool',
      'Text tool'
    ]);
    expect(searchShortcuts('nothing like this')).toEqual([]);
  });
});

describe('the keyboard', () => {
  let dialog: object | null;
  let time: number;
  beforeEach(() => {
    dialog = null;
    time = 0;
    vi.stubGlobal('document', { querySelector: () => dialog });
  });
  afterEach(() => vi.unstubAllGlobals());

  function setup() {
    const doc = createDoc({
      items: [
        createShape({ id: 'a', x: 100, y: 100 }),
        createShape({ id: 'b', x: 300, y: 100, lock: 'position' })
      ]
    });
    const store = new EditorStore(doc, { now: () => time });
    const shell = {
      zoomTo: vi.fn(),
      fit: vi.fn(),
      save: vi.fn(),
      showShortcuts: vi.fn(),
      export: vi.fn(),
      addPhotos: vi.fn(),
      replacePhoto: vi.fn(),
      clipboard: vi.fn(),
      photoSize: vi.fn(),
      middle: vi.fn(),
      report: vi.fn(),
      editCutout: vi.fn(),
      cutouts: {} as Shell['cutouts']
    };
    const keyboard = new Keyboard(store, shell satisfies Shell, 'other');
    const send = (type: 'down' | 'up', press: Press) => {
      const preventDefault = vi.fn();
      keyboard[type]({ ...event(press), preventDefault } as unknown as KeyboardEvent);
      return preventDefault.mock.calls.length > 0;
    };
    return {
      store,
      shell,
      keyboard,
      /** Both tell whether the browser was kept from doing something with the key. */
      down: (key: string, more: Press = {}) => send('down', { key, ...more }),
      up: (key: string, more: Press = {}) => send('up', { key, ...more }),
      at: () => [store.doc.items[0]!.x, store.doc.items[0]!.y]
    };
  }

  test('ten quick arrow presses are one undo step', () => {
    const { store, down, at } = setup();
    store.selection = ['a', 'b'];
    for (let i = 0; i < 9; i++) {
      expect(down('ArrowRight')).toBe(true);
      time += 100;
    }
    down('ArrowDown', { shiftKey: true });
    expect(at()).toEqual([109, 110]);
    // Locked in place.
    expect(store.doc.items[1]!.x).toBe(300);
    expect(store.undoLabel).toBe('Move');
    down('z', { ctrlKey: true });
    expect(at()).toEqual([100, 100]);
    expect(store.canUndo).toBe(false);
  });

  test('a press after a pause is a step of its own', () => {
    const { store, down, at } = setup();
    store.selection = ['a'];
    down('ArrowLeft');
    time += 1000;
    down('ArrowLeft');
    down('z', { ctrlKey: true });
    expect(at()).toEqual([99, 100]);
  });

  test('the browser keeps a key when no command ran', () => {
    const { store, down } = setup();
    expect(down('ArrowRight')).toBe(false);
    expect(down('Escape')).toBe(false);
    expect(down('q')).toBe(false);
    store.selection = ['b'];
    expect(down('ArrowRight')).toBe(false);
    expect(down('Escape')).toBe(true);
    expect(store.selection).toEqual([]);
  });

  test('Mod+Shift+L locks and unlocks, and Delete says what is locked', () => {
    const { store, shell, down } = setup();
    const locks = () => store.doc.items.map((item) => item.lock);
    const l = { code: 'KeyL', ctrlKey: true, shiftKey: true };
    expect(down('L', l)).toBe(false);
    store.selection = ['a', 'b'];
    expect(down('L', l)).toBe(true);
    expect(locks()).toEqual(['position', 'position']);
    expect(down('Delete')).toBe(true);
    expect(shell.report).toHaveBeenCalledOnce();
    down('L', l);
    expect(locks()).toEqual(['none', 'none']);
  });

  test('nothing runs behind an open dialog, or for a key that was used already', () => {
    const { store, down } = setup();
    store.selection = ['a'];
    expect(down('Delete', { defaultPrevented: true })).toBe(false);
    dialog = {};
    expect(down('Delete')).toBe(false);
    expect(store.doc.items.length).toBe(2);
  });

  test('a held key repeats a move but not a save', () => {
    const { store, shell, down, at } = setup();
    store.selection = ['a'];
    down('ArrowRight');
    down('ArrowRight', { repeat: true });
    expect(at()).toEqual([102, 100]);
    down('s', { ctrlKey: true });
    // The browser's own dialog for saving stays away all the same.
    expect(down('s', { ctrlKey: true, repeat: true })).toBe(true);
    expect(shell.save).toHaveBeenCalledTimes(1);
  });

  test('zoom, fit and help are asked of the editor', () => {
    const { store, shell, down } = setup();
    store.view = { zoom: 2, x: 0, y: 0 };
    down('=', { ctrlKey: true });
    down('-', { ctrlKey: true });
    down('0', { ctrlKey: true });
    expect(shell.zoomTo.mock.calls).toEqual([[2.5], [1.6], [1]]);
    down('!', { code: 'Digit1', shiftKey: true });
    expect(shell.fit).toHaveBeenCalledTimes(1);
    down('?', { shiftKey: true });
    expect(shell.showShortcuts).toHaveBeenCalledTimes(1);
  });

  test('Space holds the hand tool until it is released', () => {
    const { store, down, up } = setup();
    expect(down(' ')).toBe(true);
    expect(store.tool).toBe('hand');
    expect(down(' ', { repeat: true })).toBe(true);
    expect(up('a')).toBe(false);
    expect(store.tool).toBe('hand');
    // Otherwise a button that has the focus would be pressed.
    expect(up(' ')).toBe(true);
    expect(store.tool).toBe('select');
    expect(up(' ')).toBe(false);
  });

  test('Space presses a button that was reached with Tab, but not one that was clicked', () => {
    const { store, keyboard, down, up } = setup();
    const target = inside('button');
    const focus = (visible: boolean) =>
      keyboard.focus({ target: { matches: () => visible } } as unknown as FocusEvent);
    focus(true);
    expect(down(' ', { target })).toBe(false);
    expect(up(' ', { target })).toBe(false);
    focus(false);
    expect(down(' ', { target })).toBe(true);
    expect(store.tool).toBe('hand');
    expect(up(' ', { target })).toBe(true);
    // Reached with Tab, then clicked: the focus was there already.
    focus(true);
    keyboard.press();
    expect(down(' ', { target })).toBe(true);
    // The document itself can be a target, and it matches nothing.
    keyboard.focus({ target: {} } as unknown as FocusEvent);
    keyboard.focus({ target: null } as FocusEvent);
    expect(down(' ', { target })).toBe(true);
  });

  test('Enter adjusts a photo and is done with it, but presses a button reached with Tab', () => {
    const { store, keyboard, down } = setup();
    expect(down('Enter')).toBe(false);
    const content = { assetId: 'x', fit: 'cover', zoom: 1, panX: 0, panY: 0 } as const;
    const photo = createPhoto({ id: 'p', content });
    store.commit('Add photo', (doc) => ({ ...doc, items: [...doc.items, photo] }));
    store.selection = ['p'];
    expect(down('Enter')).toBe(true);
    expect(store.adjusting).toBe('p');
    expect(down('Enter', { repeat: true })).toBe(true);
    expect(store.adjusting).toBe('p');

    const target = inside('button');
    keyboard.focus({ target: { matches: () => true } } as unknown as FocusEvent);
    expect(down('Enter', { target })).toBe(false);
    keyboard.press();
    expect(down('Enter', { target })).toBe(true);
    expect(store.adjusting).toBeNull();

    down('Enter');
    expect(down('Escape')).toBe(true);
    expect([store.adjusting, store.selection]).toEqual([null, ['p']]);
  });

  test('a dialog that opens while Space is held gets its release', () => {
    const { store, down, up } = setup();
    down(' ');
    dialog = {};
    expect(up(' ')).toBe(false);
    expect(store.tool).toBe('select');
  });

  test('Space is let go when the window loses the focus, or when Cmd hides its release', () => {
    const { store, keyboard, down, up } = setup();
    down(' ');
    keyboard.release();
    expect(store.tool).toBe('select');
    down(' ');
    expect(up('Meta')).toBe(false);
    expect(store.tool).toBe('select');
  });

  test('releasing Space goes back to the tool from before, unless another one was chosen', () => {
    const { store, down, up } = setup();
    down('h');
    down(' ');
    up(' ');
    expect(store.tool).toBe('hand');
    down('v');
    down(' ');
    store.tool = 'text';
    up(' ');
    expect(store.tool).toBe('text');
  });

  test('the hand stays when H is pressed while Space is held', () => {
    const { store, down, up } = setup();
    down(' ');
    down('h');
    expect(up(' ')).toBe(true);
    expect(store.tool).toBe('hand');
  });

  test('a drag keeps its tool', () => {
    const { store, down } = setup();
    store.live = { kind: 'move', x: 0, y: 0, w: 1, h: 1, rotation: 0, pointer: { x: 0, y: 0 } };
    expect(down(' ')).toBe(false);
    down('h');
    expect(store.tool).toBe('select');
  });
});
