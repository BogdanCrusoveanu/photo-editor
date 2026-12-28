<script lang="ts">
  // All items of the design, the front one first. Also those that the canvas cannot select.

  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import Lock from '@lucide/svelte/icons/lock';
  import LockOpen from '@lucide/svelte/icons/lock-open';
  import Type from '@lucide/svelte/icons/type';
  import { onDestroy, tick } from 'svelte';
  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import type { Point } from '#lib/doc/geometry.ts';
  import { NAME_CHARS } from '#lib/doc/names.ts';
  import { renameItem, setVisible } from '#lib/doc/ops.ts';
  import type { Fill, Item } from '#lib/doc/types.ts';
  import { thumbnailUrl } from '#lib/library/photos.svelte.ts';
  import PointMenu from '#lib/ui/PointMenu.svelte';
  import type { PickKeys } from '#lib/ui/sortable.ts';
  import SortableList from '#lib/ui/SortableList.svelte';
  import { lockChoices, pressLock } from '../commands.ts';
  import { moveLayers, pickLayer } from '../layers.ts';
  import { formatKeys } from '../shortcuts.ts';
  import { getEditor } from '../store.svelte.ts';

  type Props = {
    /** Shows the properties of the design. */
    onbackground: () => void;
  };

  let { onbackground }: Props = $props();

  const store = getEditor();

  const layers = $derived(store.doc.items.toReversed());
  const selected = $derived(new Set(store.selection));
  let list = $state<SortableList<Item>>();

  // Whatever joins the selection comes into view, wherever it was selected.
  let known: ReadonlySet<string> = new Set();
  $effect(() => {
    const added = store.selection.findLast((id) => !known.has(id));
    known = selected;
    if (added !== undefined) list?.reveal(added);
  });

  onDestroy(() => (store.hovered = null));

  /** The row that Shift selects from. */
  let anchor: string | null = null;

  function pick(id: string, keys: PickKeys) {
    const rows = layers.map((item) => item.id);
    const picked = pickLayer(rows, { selection: store.selection, anchor }, id, keys);
    anchor = picked.anchor;
    store.selection = picked.selection;
  }

  function toggleVisible({ id, visible }: Item) {
    store.commit(visible ? 'Hide' : 'Show', (doc) => setVisible(doc, [id], !visible));
  }

  let lockMenu = $state<PointMenu>();
  /** The item that the lock menu is for. */
  let locking = $state<string | null>(null);
  const locks = $derived(locking === null ? [] : [lockChoices(store, [locking])]);

  /** At a point of the window, or beside the button. */
  function showLocks({ id }: Item, button: HTMLElement, at?: Point) {
    const { right, top } = button.getBoundingClientRect();
    locking = id;
    lockMenu?.show(at ?? { x: right, y: top });
  }

  type OnButton<E> = E & { currentTarget: HTMLElement };

  function lockContextMenu(event: OnButton<MouseEvent>, item: Item) {
    event.preventDefault();
    const { clientX: x, clientY: y, currentTarget } = event;
    // The menu key sends this too, and not every browser then says where the button is.
    showLocks(item, currentTarget, x || y ? { x, y } : undefined);
  }

  /** Not left to the browser, because on macOS these keys open no menu. */
  function lockKeydown(event: OnButton<KeyboardEvent>, item: Item) {
    if (event.key !== 'F10' || !event.shiftKey) return;
    event.preventDefault();
    showLocks(item, event.currentTarget);
  }

  let renaming = $state<string | null>(null);
  let draft = $state('');

  function startRename(id: string) {
    draft = layers.find((item) => item.id === id)?.name ?? '';
    renaming = id;
  }

  /** `refocus` is false when the focus has already gone somewhere else. */
  async function stopRename(save: boolean, refocus: boolean) {
    const id = renaming;
    if (id === null) return;
    renaming = null;
    if (save) store.commit('Rename', (doc) => renameItem(doc, id, draft));
    if (!refocus) return;
    await tick();
    list?.focus(id);
  }

  function keydown(event: KeyboardEvent) {
    // Enter and Escape can belong to an input method that is composing a character.
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    stopRename(event.key === 'Enter', true);
  }

  function edit(input: HTMLInputElement) {
    input.focus();
    input.select();
  }

  /** One colour for a small drawing, or `null` for transparent. */
  function colorOf(fill: Fill): string | null {
    if (fill.kind === 'none') return null;
    return fill.kind === 'solid' ? fill.color : fill.from;
  }
</script>

{#snippet content(item: Item)}
  <span
    class={[
      'grid size-7 shrink-0 place-items-center overflow-hidden rounded-sm',
      item.kind === 'photo' && item.content ? 'ui-checkerboard' : 'p-0.5',
      !item.visible && 'opacity-50'
    ]}
  >
    {#if item.kind === 'text'}
      <Type size={16} aria-hidden="true" />
    {:else if item.kind === 'photo' && item.content}
      <img
        class="size-full object-cover"
        src={thumbnailUrl(item.content.assetId)}
        alt=""
        loading="lazy"
        draggable="false"
      />
    {:else}
      <ShapeDrawing
        shape={item.shape}
        width={item.w}
        height={item.h}
        fill={item.kind === 'shape' ? colorOf(item.fill) : undefined}
      />
    {/if}
  </span>
  {#if renaming === item.id}
    <input
      class="ui-input"
      aria-label="Layer name"
      maxlength={NAME_CHARS}
      bind:value={draft}
      onkeydown={keydown}
      onblur={() => stopRename(true, false)}
      {@attach edit}
    />
  {:else}
    <span class={['truncate', !item.visible && 'text-muted']} title={item.name}>{item.name}</span>
  {/if}
{/snippet}

{#snippet actions(item: Item, tabindex: number)}
  {const isFree = $derived(item.lock === 'none')}
  {const lockName = $derived(isFree ? 'Lock' : 'Unlock')}
  <!-- Not `IconButton`: hundreds of its tooltips would make the panel slow to open. -->
  <div role="gridcell">
    <button
      type="button"
      class={['ui-button ui-button-ghost ui-icon-button', item.visible && 'text-muted']}
      {tabindex}
      title={item.visible ? 'Hide' : 'Show'}
      aria-label="{item.visible ? 'Hide' : 'Show'} {item.name}"
      onclick={() => toggleVisible(item)}
    >
      {#if item.visible}<Eye size={16} />{:else}<EyeOff size={16} />{/if}
    </button>
  </div>
  <div role="gridcell">
    <button
      type="button"
      class={['ui-button ui-button-ghost ui-icon-button', isFree && 'text-muted']}
      {tabindex}
      title="{lockName}. Right-click or {formatKeys('Shift+F10')} for more choices."
      aria-label="{lockName} {item.name}"
      onclick={() => pressLock(store, [item.id])}
      oncontextmenu={(event) => lockContextMenu(event, item)}
      onkeydown={(event) => lockKeydown(event, item)}
    >
      {#if isFree}<LockOpen size={16} />{:else}<Lock size={16} />{/if}
    </button>
  </div>
{/snippet}

{#if layers.length > 0}
  <SortableList
    bind:this={list}
    label="Layers"
    items={layers}
    keyOf={(item) => item.id}
    nameOf={(item) => item.name}
    {selected}
    onpick={pick}
    onmove={(ids, index) => store.commit('Reorder', (doc) => moveLayers(doc, ids, index))}
    onrename={startRename}
    onpoint={(id) => (store.hovered = id)}
    {content}
    {actions}
  />
{:else}
  <p class="mb-2 text-muted">Photos, shapes and text that you add are listed here.</p>
{/if}

<!-- One for all rows, for the same reason that their buttons have no `IconButton`. -->
<PointMenu bind:this={lockMenu} label="Lock" items={locks} />

<!-- As far from the edge as the pictures of the rows above. -->
<button
  type="button"
  class="mt-1 flex min-h-9 w-full items-center gap-2 rounded-control pl-6 text-left hover:bg-bg aria-pressed:text-accent pointer-coarse:min-h-12 pointer-coarse:pl-11"
  aria-pressed={store.selection.length === 0}
  title="Show the properties of the design"
  onclick={onbackground}
>
  <span class="size-7 shrink-0 p-0.5">
    <ShapeDrawing
      shape={store.doc.shape}
      width={store.doc.width}
      height={store.doc.height}
      fill={colorOf(store.doc.background)}
    />
  </span>
  Background
</button>
