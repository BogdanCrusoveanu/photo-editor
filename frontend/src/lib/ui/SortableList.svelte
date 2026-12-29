<script lang="ts" generics="T">
  // A list whose rows can be picked, and dragged to another place, all of it with the keyboard too.
  // Tab goes to one row, and the arrows go from there to the others. A row that was clicked leaves the
  // keys alone, so that they can be shortcuts.

  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import { onDestroy, tick, untrack, type Snippet } from 'svelte';
  import { indexOfPlace, isSame, placeAt, placeOf, stepPlace, type PickKeys } from './sortable.ts';

  type Props = {
    /** Read by screen readers. */
    label: string;
    items: readonly T[];
    keyOf: (item: T) => string;
    nameOf: (item: T) => string;
    /** The rows that are picked. They move together. */
    selected: ReadonlySet<string>;
    /** Rows that go along with a row that is moved, such as those below a heading. */
    partsOf?: (key: string) => readonly string[];
    onpick: (key: string, keys: PickKeys) => void;
    /** The index is the place among the rows that do not move, 0 at the top. */
    onmove: (keys: string[], index: number) => void;
    /** A double-click or F2. */
    onrename: (key: string) => void;
    /** The row that the pointer or the keyboard is on. */
    onpoint: (key: string | null) => void;
    content: Snippet<[T]>;
    /** The cells at the end of a row. The buttons in them take the number as their `tabindex`. */
    actions: Snippet<[T, number]>;
  };

  let {
    label,
    items,
    keyOf,
    nameOf,
    selected,
    partsOf = () => [],
    onpick,
    onmove,
    onrename,
    onpoint,
    content,
    actions
  }: Props = $props();

  /** How far the pointer goes, in pixels, before a press becomes a drag. */
  const DRAG_DISTANCE = 4;
  /** How near to the edge a drag scrolls the list, and how far at most in one frame. */
  const SCROLL_EDGE = 32;
  const SCROLL_STEP = 16;

  const id = $props.id();
  let root: HTMLElement;
  const keys = $derived(items.map(keyOf));

  /** The row that Tab goes to. */
  let current = $state<string>();
  const stop = $derived(current !== undefined && keys.includes(current) ? current : keys[0]);

  /** What moves, the row that was grabbed, and the row that it would land above. */
  type Move = {
    keys: string[];
    lead: string;
    before: string | null;
    by: 'pointer' | 'keyboard';
    /** All rows, as they were when it began. */
    all: readonly string[];
  };
  let move = $state.raw<Move | null>(null);
  const moving = $derived(new Set(move?.keys));
  /** What a screen reader says about a move with the keyboard: every new object, also with the same text. */
  let said = $state.raw({ text: '' });
  const say = (text: string) => (said = { text });

  /** Whether the focus came from the keyboard. */
  let reached = false;
  /** While the focus is put back, `reached` stays what it was. */
  let restoring = false;

  const rows = () => [...root.children] as HTMLElement[];
  const rowOf = (target: EventTarget | null) =>
    (target as Partial<Element> | null)?.closest?.<HTMLElement>('[data-row]') ?? null;
  const rowFor = (key: string) => rows().find((row) => row.dataset.row === key);
  /** What can have the focus in a row, from the grip on. */
  const cells = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>('[tabindex]')];

  /** Scrolls to a row, and has Tab go there. */
  export function reveal(key: string) {
    current = key;
    rowFor(key)?.scrollIntoView({ block: 'nearest' });
  }

  export function focus(key: string) {
    const row = rowFor(key);
    if (row) cells(row)[1]?.focus();
  }

  // A row that moves in the page loses the focus, and so does one that goes away.
  $effect.pre(() => {
    void items;
    untrack(() => {
      const active = document.activeElement as HTMLElement | null;
      const row = root?.contains(active) ? rowOf(active) : null;
      const column = row ? cells(row).indexOf(active!) : -1;
      if (!row || column < 0) return;
      const key = row.dataset.row!;
      const index = rows().indexOf(row);
      tick().then(() => {
        if (!root || document.activeElement !== document.body) return;
        const next = rowFor(key) ?? rows()[Math.min(index, items.length - 1)];
        if (!next) return;
        restoring = true;
        cells(next)[column]?.focus({ focusVisible: reached });
        restoring = false;
      });
    });
  });

  // What moves, or the row that it would land above, can be deleted meanwhile. The keyboard's place was
  // said as a number, which any other change of the rows makes wrong, such as a shortcut.
  $effect(() => {
    if (!move) return;
    const isGone = move.keys.some((key) => !keys.includes(key));
    const isStale = move.by === 'keyboard' && !isSame(move.all, keys);
    if (isGone || isStale || indexOfPlace(keys, move.keys, move.before) < 0) untrack(cancel);
  });

  function start(lead: string, by: Move['by']) {
    const picked = selected.has(lead) ? selected : new Set([lead]);
    const along = new Set([...picked].flatMap((key) => [key, ...partsOf(key)]));
    const lifted = keys.filter((key) => along.has(key));
    move = { keys: lifted, lead, before: placeOf(keys, lifted, lead), by, all: keys };
  }

  function drop() {
    if (!move) return;
    const { keys: lifted, before } = move;
    move = null;
    onmove(lifted, indexOfPlace(keys, lifted, before));
  }

  function cancel() {
    if (move?.by === 'keyboard') say('Move cancelled.');
    move = null;
  }

  /** "Tree and 2 more", and where they would be. */
  function describe({ keys: lifted, lead, before }: Move) {
    const name = nameOf(items[keys.indexOf(lead)]!);
    const place = indexOfPlace(keys, lifted, before) + lifted.indexOf(lead) + 1;
    // What goes along with a row is not counted beside it.
    const parts = new Set(lifted.flatMap(partsOf));
    const more = lifted.filter((key) => key !== lead && !parts.has(key)).length;
    return {
      what: more > 0 ? `${name} and ${more} more` : name,
      where: `position ${place} of ${keys.length}`
    };
  }

  const pickKeys = (event: MouseEvent | KeyboardEvent): PickKeys => ({
    range: event.shiftKey,
    toggle: event.ctrlKey || event.metaKey
  });

  // --- The keyboard ---

  const STEPS: Record<string, number> = {
    ArrowUp: -1,
    ArrowDown: 1,
    Home: -Infinity,
    End: Infinity
  };

  function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    const row = rowOf(target);
    // A name that is being typed takes all keys.
    if (!row || target.matches('input') || event.altKey) return;
    if (move) {
      if (move.by === 'keyboard') steer(event, move);
      return;
    }
    const key = row.dataset.row!;
    if (event.key === 'F2') {
      event.preventDefault();
      onrename(key);
      return;
    }
    if (!reached) return;

    const grip = target.closest('[data-grip]');
    const steps = STEPS[event.key];
    if (event.key === ' ' || event.key === 'Enter') {
      // The other buttons are pressed by the browser.
      if (!grip && target.closest('button')) return;
      event.preventDefault();
      if (event.repeat) return;
      if (grip) lift(key);
      else onpick(key, pickKeys(event));
    } else if (event.ctrlKey || event.metaKey) {
      return;
    } else if (steps !== undefined) {
      event.preventDefault();
      const all = rows();
      const index = Math.max(0, Math.min(all.length - 1, all.indexOf(row) + steps));
      const next = all[index]!;
      // Not every row has as many cells.
      const along = cells(next);
      along[Math.min(cells(row).indexOf(target), along.length - 1)]?.focus();
      if (event.shiftKey) onpick(next.dataset.row!, { range: true, toggle: false });
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const all = cells(row);
      all[all.indexOf(target) + (event.key === 'ArrowLeft' ? -1 : 1)]?.focus();
    }
  }

  /** Firefox presses a button when Space goes up, whatever happened when it went down. */
  function keyup(event: KeyboardEvent) {
    if (event.key === ' ' && (event.target as Element).closest('[data-grip]')) {
      event.preventDefault();
    }
  }

  function lift(key: string) {
    start(key, 'keyboard');
    const { what, where } = describe(move!);
    say(`${what} lifted, ${where}.`);
  }

  function steer(event: KeyboardEvent, lifted: Move) {
    const steps = STEPS[event.key];
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (event.repeat) return;
      const { what, where } = describe(lifted);
      say(`${what} dropped at ${where}.`);
      drop();
      tick().then(() => {
        const row = rowFor(lifted.lead);
        row?.scrollIntoView({ block: 'nearest' });
        row?.querySelector<HTMLElement>('[data-grip]')?.focus();
      });
    } else if (steps !== undefined) {
      event.preventDefault();
      const before = stepPlace(keys, lifted.keys, lifted.before, steps);
      // At the end of the list each press says the place again, but not a key that is held down.
      if (event.repeat && before === lifted.before) return;
      move = { ...lifted, before };
      const { where } = describe(move);
      say(where[0]!.toUpperCase() + where.slice(1));
      rowFor(move.before ?? keys.at(-1)!)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
    } else if (!event.ctrlKey && !event.metaKey) {
      // Not for the shortcuts, which could delete the row. Those with Mod still work, because the
      // browser would do something else with the keys.
      event.stopPropagation();
    }
  }

  function focusin(event: FocusEvent) {
    const row = rowOf(event.target);
    // Not every browser knows the option `focusVisible`.
    if (!restoring) reached = (event.target as Element).matches(':focus-visible');
    if (!row) return;
    current = row.dataset.row;
    if (reached) onpoint(row.dataset.row!);
  }

  function focusout() {
    if (move?.by === 'keyboard') cancel();
    if (reached) onpoint(null);
  }

  // --- The pointer ---

  /** A pointer that is down on a row, and where it is now. */
  let press: { pointer: number; key: string; from: number; y: number } | null = null;
  let listening = new AbortController();
  let scroller: Element;
  let frame = 0;
  /** Whether the click that ends a press belongs to a drag. */
  let dragged = false;

  function pointerdown(event: PointerEvent) {
    reached = false;
    // The focus does not leave a grip that is clicked while it has it.
    if (move?.by === 'keyboard') cancel();
    // The same one again means that its release was lost.
    if (press && press.pointer !== event.pointerId) return;
    release();
    dragged = false;
    const target = event.target as Element;
    const row = rowOf(target);
    if (!row || event.button !== 0) return;
    // A finger beside the grip scrolls the list.
    const isLoose = event.pointerType !== 'touch' && !target.closest('button, input');
    if (!isLoose && !target.closest('[data-grip]')) return;

    press = {
      pointer: event.pointerId,
      key: row.dataset.row!,
      from: event.clientY,
      y: event.clientY
    };
    listening = new AbortController();
    const { signal } = listening;
    window.addEventListener('pointermove', pointermove, { signal });
    window.addEventListener('pointerup', pointerup, { signal });
    window.addEventListener('pointercancel', pointercancel, { signal });
    window.addEventListener('keydown', escape, { capture: true, signal });
  }

  function pointermove(event: PointerEvent) {
    if (event.pointerId !== press?.pointer) return;
    press.y = event.clientY;
    if (dragged || Math.abs(press.y - press.from) < DRAG_DISTANCE) return;
    dragged = true;
    root.setPointerCapture(press.pointer);
    scroller = scrollerOf(root);
    start(press.key, 'pointer');
    follow();
  }

  function pointerup(event: PointerEvent) {
    if (event.pointerId !== press?.pointer) return;
    if (dragged) aim();
    release();
    if (dragged) drop();
  }

  function pointercancel(event: PointerEvent) {
    if (event.pointerId !== press?.pointer) return;
    release();
    cancel();
  }

  /** Escape is for the drag alone: nothing else closes or deselects. */
  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !dragged) return;
    event.preventDefault();
    event.stopPropagation();
    // The button is still down, and what is under the pointer should hear of it again.
    if (press && root.hasPointerCapture(press.pointer)) root.releasePointerCapture(press.pointer);
    release();
    cancel();
  }

  function release() {
    press = null;
    listening.abort();
    cancelAnimationFrame(frame);
  }
  onDestroy(release);

  /** Goes on for as long as the drag, because the list can scroll under a pointer that rests. */
  function follow() {
    if (!press || move?.by !== 'pointer') return;
    const { top, bottom } = scroller.getBoundingClientRect();
    const past =
      Math.min(0, press.y - top - SCROLL_EDGE) + Math.max(0, press.y - bottom + SCROLL_EDGE);
    if (past) {
      scroller.scrollTop += Math.sign(past) * Math.min(SCROLL_STEP, Math.ceil(Math.abs(past) / 3));
    }
    aim();
    frame = requestAnimationFrame(follow);
  }

  function aim() {
    if (!press || !move) return;
    const places = rows().map((row) => {
      const { top, height } = row.getBoundingClientRect();
      return { key: row.dataset.row!, middle: top + height / 2 };
    });
    const before = placeAt(places, move.keys, press.y);
    if (before !== move.before) move = { ...move, before };
  }

  function scrollerOf(element: Element): Element {
    for (let at = element.parentElement; at; at = at.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
    }
    return document.documentElement;
  }

  /** The row that a click is for, if it is not for a button or the name field in it. */
  function clicked(event: MouseEvent) {
    const isOwn = (event.target as Element).closest('button:not([data-grip]), input');
    return isOwn ? null : rowOf(event.target);
  }

  function click(event: MouseEvent) {
    const row = clicked(event);
    if (row && !dragged) onpick(row.dataset.row!, pickKeys(event));
    dragged = false;
  }

  function doubleClick(event: MouseEvent) {
    const row = clicked(event);
    const { range, toggle } = pickKeys(event);
    if (row && !range && !toggle) onrename(row.dataset.row!);
  }
</script>

<p id="{id}-help" hidden>
  Press Space to lift, the arrow keys to move, Space to drop, and Escape to cancel.
</p>
<p class="sr-only" aria-live="assertive">
  {#key said}<span>{said.text}</span>{/key}
</p>

<div
  bind:this={root}
  class={['select-none', move?.by === 'pointer' && 'cursor-grabbing']}
  role="grid"
  tabindex="-1"
  aria-label={label}
  aria-multiselectable="true"
  onkeydown={keydown}
  onkeyup={keyup}
  onfocusin={focusin}
  onfocusout={focusout}
  onpointerdown={pointerdown}
  onpointerover={(event) => onpoint(rowOf(event.target)?.dataset.row ?? null)}
  onpointerleave={() => onpoint(null)}
  onclick={click}
  ondblclick={doubleClick}
>
  {#each items as item (keyOf(item))}
    {const key = $derived(keyOf(item))}
    {const picked = $derived(selected.has(key))}
    {const tabindex = $derived(key === stop ? 0 : -1)}
    <div
      class={[
        'row',
        picked && 'picked',
        moving.has(key) && 'moving',
        move?.before === key && 'line-above',
        move?.before === null && key === keys.at(-1) && 'line-below'
      ]}
      role="row"
      data-row={key}
    >
      <div role="gridcell">
        <button
          type="button"
          class="grip"
          {tabindex}
          title="Drag to move"
          aria-label="Move {nameOf(item)}"
          aria-describedby="{id}-help"
          data-grip
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
      </div>
      <!-- Selected instead of its row, because this is what has the focus. Both would be said twice. -->
      <div
        class="flex min-w-0 flex-1 touch-manipulation items-center gap-2 self-stretch rounded-control -outline-offset-2"
        role="gridcell"
        {tabindex}
        aria-selected={picked}
      >
        {@render content(item)}
      </div>
      {@render actions(item, tabindex)}
    </div>
  {/each}
</div>

<style>
  .row {
    position: relative;
    display: flex;
    align-items: center;
    padding-block: 2px;
    border-radius: var(--radius-control);
  }

  .row:hover {
    background: var(--bg);
  }

  .picked,
  .picked:hover {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
    box-shadow: inset 2px 0 0 var(--accent);
  }

  /* Not the grip, which can have the focus. */
  .moving > :global(:not(:first-child)) {
    opacity: 0.5;
  }

  .line-above::before,
  .line-below::after {
    content: '';
    position: absolute;
    inset-inline: 0;
    z-index: 1;
    height: 2px;
    background: var(--accent);
  }

  .line-above::before {
    top: -1px;
  }

  .line-below::after {
    bottom: -1px;
  }

  .grip {
    display: grid;
    place-items: center;
    width: 24px;
    height: var(--control-h);
    border-radius: var(--radius-control);
    color: var(--muted);
    cursor: inherit;
    touch-action: none;
  }

  .row:hover .grip {
    cursor: grab;
  }

  @media (pointer: coarse) {
    .grip {
      width: var(--control-h);
    }
  }
</style>
