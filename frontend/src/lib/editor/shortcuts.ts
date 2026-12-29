// The keyboard shortcuts of the editor, see `shortcuts.md § Keyboard`. Tooltips, menus and the help
// dialog take the keys from the table here.

import { commands, type Command, type CommandId, type Shell } from './commands.ts';
import type { EditorStore, Tool } from './store.svelte.ts';

export type Platform = 'mac' | 'other';

export interface Shortcut {
  command: CommandId;
  /** Each one works. `Mod` is Cmd on macOS and Ctrl elsewhere, and comes before `Shift`. */
  keys: readonly string[];
  /** Runs again and again while the keys are held down. */
  repeats?: true;
  /** For a tool: it is chosen only until the key is released. */
  hold?: true;
  /** The browser acts on the keys itself, so they are only listed here. */
  native?: true;
  /** Runs for the same keys while `command` is off. */
  otherwise?: CommandId;
  /** Named in the help instead of the command. */
  help?: string;
}

export const shortcutGroups: readonly { name: string; shortcuts: readonly Shortcut[] }[] = [
  {
    name: 'Edit',
    shortcuts: [
      { command: 'undo', keys: ['Mod+Z'], repeats: true },
      { command: 'redo', keys: ['Mod+Shift+Z', 'Mod+Y'], repeats: true },
      { command: 'addPhotos', keys: ['P'] },
      {
        command: 'adjustPhoto',
        keys: ['Enter'],
        otherwise: 'editText',
        help: 'Adjust photo, or edit text'
      },
      { command: 'bold', keys: ['Mod+B'] },
      { command: 'italic', keys: ['Mod+I'] },
      { command: 'copy', keys: ['Mod+C'], native: true },
      { command: 'cut', keys: ['Mod+X'], native: true },
      { command: 'paste', keys: ['Mod+V'], native: true },
      { command: 'duplicate', keys: ['Mod+D'] },
      { command: 'delete', keys: ['Delete', 'Backspace'] },
      { command: 'selectAll', keys: ['Mod+A'] },
      { command: 'selectNone', keys: ['Escape'] }
    ]
  },
  {
    name: 'Arrange',
    shortcuts: [
      { command: 'fillDesign', keys: ['F'] },
      { command: 'nudgeLeft', keys: ['ArrowLeft'], repeats: true },
      { command: 'nudgeRight', keys: ['ArrowRight'], repeats: true },
      { command: 'nudgeUp', keys: ['ArrowUp'], repeats: true },
      { command: 'nudgeDown', keys: ['ArrowDown'], repeats: true },
      { command: 'nudgeLeftFar', keys: ['Shift+ArrowLeft'], repeats: true },
      { command: 'nudgeRightFar', keys: ['Shift+ArrowRight'], repeats: true },
      { command: 'nudgeUpFar', keys: ['Shift+ArrowUp'], repeats: true },
      { command: 'nudgeDownFar', keys: ['Shift+ArrowDown'], repeats: true },
      { command: 'forward', keys: ['Mod+]'], repeats: true },
      { command: 'backward', keys: ['Mod+['], repeats: true },
      { command: 'toFront', keys: ['Mod+Shift+]'] },
      { command: 'toBack', keys: ['Mod+Shift+['] },
      { command: 'toggleLock', keys: ['Mod+Shift+L'] },
      { command: 'group', keys: ['Mod+G'] },
      { command: 'ungroup', keys: ['Mod+Shift+G'] }
    ]
  },
  {
    name: 'Tools',
    shortcuts: [
      { command: 'selectTool', keys: ['V'] },
      { command: 'handTool', keys: ['H'] },
      { command: 'handTool', keys: ['Space'], hold: true },
      { command: 'shapeTool', keys: ['S'] },
      { command: 'textTool', keys: ['T'] }
    ]
  },
  {
    name: 'View',
    shortcuts: [
      { command: 'zoomIn', keys: ['Mod+='], repeats: true },
      { command: 'zoomOut', keys: ['Mod+-'], repeats: true },
      { command: 'zoomFull', keys: ['Mod+0'] },
      { command: 'zoomFit', keys: ['Shift+1'] }
    ]
  },
  {
    name: 'General',
    shortcuts: [
      { command: 'save', keys: ['Mod+S'] },
      { command: 'export', keys: ['Mod+E'] },
      { command: 'showShortcuts', keys: ['?'] }
    ]
  }
];

const all = shortcutGroups.flatMap((group) => group.shortcuts);
const byKeys = new Map(
  all
    .filter((shortcut) => !shortcut.native)
    .flatMap((shortcut) => shortcut.keys.map((keys) => [keys, shortcut]))
);

/** What an open dialog, menu or list does with the keys is its own business. */
const LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
/** Not a slider: nobody types there, and it takes the few keys that it uses. */
const FIELD =
  'input:not([type="range"]), textarea, select, [contenteditable]:not([contenteditable="false"])';
/** A closed list of choices goes to the choice whose name is typed. */
const CHOICES = '[role="combobox"]';

function closestTo(target: EventTarget | null, selector: string) {
  const node = target as (Partial<Element> & { parentElement?: Element | null }) | null;
  // The clipboard events can aim at a text, which has no `closest` of its own.
  return !!(node?.closest ? node : node?.parentElement)?.closest?.(selector);
}

/** Whether the user types there. */
export const isInField = (target: EventTarget | null) => closestTo(target, FIELD);

/** Shift is only how these are typed on some keyboards, so it does not count. */
const SIGNS = new Set(['=', '-', '?']);
const BRACKETS: Record<string, string> = { BracketLeft: '[', BracketRight: ']' };

type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing' | 'target'
>;

/** The shortcut for a key press, or `null` if there is none or the keys belong to something else. */
export function matchShortcut(event: KeyPress, platform: Platform): Shortcut | null {
  const { key, ctrlKey, metaKey } = event;
  const [mod, other] = platform === 'mac' ? [metaKey, ctrlKey] : [ctrlKey, metaKey];
  // Ctrl and Alt together are AltGr, which types characters.
  if (event.isComposing || event.altKey || other) return null;

  const isIn = (selector: string) => closestTo(event.target, selector);
  if (isIn(LAYER)) return null;
  if (key !== 'Escape' && isInField(event.target)) return null;
  if (!mod && key.length === 1 && isIn(CHOICES)) return null;

  for (const name of keyNames(event)) {
    const found = byKeys.get(mod ? `Mod+${name}` : name);
    if (found) return found;
  }
  return null;
}

/**
 * What the pressed key can be called in the table. What it types comes first, so a key that says
 * "+" zooms in, even where other keyboards have a bracket.
 */
function keyNames({ key, code, shiftKey }: KeyPress): string[] {
  const shifted = (name: string) => (shiftKey && !SIGNS.has(name) ? `Shift+${name}` : name);
  // Caps Lock changes the case, and so does Shift.
  let typed = key.length === 1 ? key.toUpperCase() : key;
  if (key === ' ') typed = 'Space';
  // Browsers zoom in with both, because they share a key on many keyboards.
  if (key === '+') typed = '=';

  let place = BRACKETS[code] ?? /^Digit(\d)$/.exec(code)?.[1];
  // Greek, Cyrillic and other alphabets have no key that types the Latin letter.
  if (key.length === 1 && key > '\x7f') place ??= /^Key([A-Z])$/.exec(code)?.[1];
  return [typed, place].filter((name) => name !== undefined).map(shifted);
}

const PLATFORM: Platform = /mac|iphone|ipad/i.test(navigator.platform) ? 'mac' : 'other';

const NAMES: Record<string, string> = {
  Mod: 'Ctrl',
  Escape: 'Esc',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓'
};
const MAC_NAMES: Record<string, string> = {
  ...NAMES,
  Mod: '⌘',
  Shift: '⇧',
  Delete: '⌦',
  Backspace: '⌫'
};

/** Keys from the table as people read them: `Ctrl+Shift+Z`, or `⇧⌘Z` on macOS. */
export function formatKeys(keys: string, platform = PLATFORM): string {
  if (platform === 'other') {
    return keys
      .split('+')
      .map((name) => NAMES[name] ?? name)
      .join('+');
  }
  return keys
    .replace('Mod+Shift', 'Shift+Mod')
    .split('+')
    .map((name) => MAC_NAMES[name] ?? name)
    .join('');
}

/** The first keys of a command, for a tooltip or a menu. */
export function keysOf(command: CommandId, platform = PLATFORM): string | undefined {
  const keys = all.find((shortcut) => shortcut.command === command)?.keys[0];
  return keys && formatKeys(keys, platform);
}

export type HelpGroup = { name: string; rows: { label: string; keys: string[] }[] };

/** What the help dialog lists. Every word of the query must be in the name, the keys or the group. */
export function searchShortcuts(query: string, platform = PLATFORM): HelpGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return shortcutGroups
    .map(({ name, shortcuts }) => {
      // The four directions of a move have one name and share a row.
      const rows = new Map<string, { keys: string[]; text: string }>();
      for (const { command, keys, hold, help } of shortcuts) {
        const title = help ?? commands[command].label;
        const label = hold ? `Hold for the ${title.toLowerCase()}` : title;
        const row = rows.get(label) ?? { keys: [], text: `${name} ${label}` };
        for (const each of keys) {
          const shown = formatKeys(each, platform);
          row.keys.push(shown);
          // Also by the words, because nobody can type "⌘" or "←".
          row.text += ` ${shown} ${each.replace('Mod', platform === 'mac' ? 'Cmd' : 'Ctrl')}`;
        }
        rows.set(label, row);
      }
      const found = [...rows].filter(([, { text }]) =>
        words.every((word) => text.toLowerCase().includes(word))
      );
      return { name, rows: found.map(([label, { keys }]) => ({ label, keys })) };
    })
    .filter(({ rows }) => rows.length > 0);
}

export const isDialogOpen = () => document.querySelector('[aria-modal="true"]') !== null;

/** Runs the commands for the keys. One for each open editor, which passes it the window's events. */
export class Keyboard {
  /** The tool to go back to, while another one is held. */
  private before: Tool | null = null;
  /** Whether the element that has the focus got it from the keyboard. */
  private reached = false;

  constructor(
    private readonly store: EditorStore,
    private readonly shell: Shell,
    private readonly platform = PLATFORM
  ) {}

  /** Asked when the focus arrives: once a key is down, browsers say yes for a clicked button too. */
  readonly focus = (event: FocusEvent) => {
    const target = event.target as Partial<Element> | null;
    this.reached = target?.matches?.(':focus-visible') ?? false;
  };

  /** A click on a button that already has the focus does not make it arrive again. */
  readonly press = () => {
    this.reached = false;
  };

  readonly down = (event: KeyboardEvent) => {
    // The focus can be outside an open dialog, after a click or when its button was switched off.
    if (event.defaultPrevented || isDialogOpen()) return;
    const shortcut = matchShortcut(event, this.platform);
    if (!shortcut) return;
    // Space and Enter press a button that was reached with Tab, but not one that was just clicked.
    const target = event.target as Partial<Element> | null;
    const presses = shortcut.hold || event.key === 'Enter';
    if (presses && this.reached && target?.closest?.('button, a')) return;
    let command: Command = commands[shortcut.command];
    if (!command.isEnabled(this.store) && shortcut.otherwise)
      command = commands[shortcut.otherwise];
    if (!command.isEnabled(this.store)) return;
    event.preventDefault();
    if (event.repeat && !shortcut.repeats) return;
    if (shortcut.hold) this.before = this.store.tool;
    // Chosen while it is held, the hand stays.
    else if (this.before !== null && shortcut.command === 'handTool') this.before = 'hand';
    command.run(this.store, this.shell);
  };

  readonly up = (event: KeyboardEvent) => {
    // While Cmd is down, macOS does not tell when other keys are released.
    if (this.before === null || (event.key !== ' ' && event.key !== 'Meta')) return;
    // Otherwise a button that still has the focus is pressed. In a dialog that has opened since, the
    // key is the dialog's.
    if (event.key === ' ' && !isDialogOpen()) event.preventDefault();
    this.release();
  };

  /** Lets go of a held tool. Also for when the window loses the focus and hears no more keys. */
  readonly release = () => {
    if (this.before === null) return;
    // Unless another tool was chosen in the meantime.
    if (this.store.tool === 'hand') this.store.tool = this.before;
    this.before = null;
  };
}
