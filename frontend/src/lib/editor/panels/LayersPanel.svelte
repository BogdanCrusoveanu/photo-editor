<script lang="ts">
  // All items of the design, the front one first. Also those that the canvas cannot select.

  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import Group from '@lucide/svelte/icons/group';
  import Lock from '@lucide/svelte/icons/lock';
  import LockOpen from '@lucide/svelte/icons/lock-open';
  import Type from '@lucide/svelte/icons/type';
  import { onDestroy, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import type { Point } from '#lib/doc/geometry.ts';
  import { enteredGroup, wholeGroup } from '#lib/doc/groups.ts';
  import { NAME_CHARS } from '#lib/doc/names.ts';
  import { renameItem, setVisible } from '#lib/doc/ops.ts';
  import type { Fill, Item } from '#lib/doc/types.ts';
  import { thumbnailUrl } from '#lib/library/photos.svelte.ts';
  import PointMenu from '#lib/ui/PointMenu.svelte';
  import type { PickKeys } from '#lib/ui/sortable.ts';
  import SortableList from '#lib/ui/SortableList.svelte';
  import { lockChoices, pressLock } from '../commands.ts';
  import { idsOfRow, layerRows, moveLayers, pickLayer, type LayerRow } from '../layers.ts';
  import { formatKeys } from '../shortcuts.ts';
  import { getEditor } from '../store.svelte.ts';

  type Props = {
    /** Shows the properties of the design. */
    onbackground: () => void;
  };

  let { onbackground }: Props = $props();

  const store = getEditor();

  /** The groups that show their members. */
  const open = new SvelteSet<string>();
  const layers = $derived(layerRows(store.doc, open));
  const rowsByKey = $derived(new Map(layers.map((row) => [row.key, row])));
  const items = $derived(new Set(store.selection));
  /** The rows of which every item is selected. */
  const selected = $derived(
    new Set(
      layers.filter((row) => idsOfRow(row).every((id) => items.has(id))).map((row) => row.key)
    )
  );
  const hasGroups = $derived(layers.some((row) => row.kind === 'group'));
  let list = $state<SortableList<LayerRow>>();

  const idsOf = (key: string) => {
    const row = rowsByKey.get(key);
    return row ? idsOfRow(row) : [];
  };

  // Whatever joins the selection comes into view, wherever it was selected.
  let known: ReadonlySet<string> = new Set();
  $effect(() => {
    const { selection } = store;
    let added = selection.findLast((id) => !known.has(id));
    // Going into a group, down to one member, adds nothing but is to be shown too.
    if (added === undefined && selection.length < known.size) {
      if (untrack(() => enteredGroup(store.doc, selection)) !== null) added = selection.at(-1);
    }
    known = items;
    if (added !== undefined) untrack(() => reveal(added));
  });

  // Forgets the groups that are gone.
  $effect(() => {
    const groups = new Set(store.doc.items.map((item) => item.groupId));
    for (const id of open) if (!groups.has(id)) open.delete(id);
  });

  async function reveal(id: string) {
    const groupId = store.doc.items.find((item) => item.id === id)?.groupId ?? null;
    let key = id;
    if (groupId !== null) {
      // A whole group is shown by its head. One of its members, by opening it.
      if (wholeGroup(store.doc, store.selection) === groupId) key = groupId;
      else if (!open.has(groupId)) {
        open.add(groupId);
        await tick();
      }
    }
    list?.reveal(key);
  }

  function toggleOpen(groupId: string) {
    if (!open.delete(groupId)) open.add(groupId);
  }

  onDestroy(() => (store.hovered = null));

  /** The row that Shift selects from. */
  let anchor: string | null = null;

  function pick(id: string, keys: PickKeys) {
    const rows = layers.map((row) => row.key);
    const picked = pickLayer(rows, { selection: store.selection, anchor }, id, keys, idsOf);
    anchor = picked.anchor;
    // What the user picks here needs no revealing, which would open a group.
    known = new Set(picked.selection);
    store.selection = picked.selection;
  }

  const membersOf = (row: LayerRow) => (row.kind === 'item' ? [row.item] : row.members);
  /** A group counts as shown while any of it is. */
  const isShown = (row: LayerRow) => membersOf(row).some((item) => item.visible);
  const nameOf = (row: LayerRow) =>
    row.kind === 'item' ? row.item.name : `Group of ${row.members.length}`;

  function toggleVisible(row: LayerRow) {
    const visible = isShown(row);
    store.commit(visible ? 'Hide' : 'Show', (doc) => setVisible(doc, idsOfRow(row), !visible));
  }

  let lockMenu = $state<PointMenu>();
  /** The row that the lock menu is for. */
  let locking = $state<string | null>(null);
  const locks = $derived(locking === null ? [] : [lockChoices(store, idsOf(locking))]);

  /** At a point of the window, or beside the button. */
  function showLocks({ key }: LayerRow, button: HTMLElement, at?: Point) {
    const { right, top } = button.getBoundingClientRect();
    locking = key;
    lockMenu?.show(at ?? { x: right, y: top });
  }

  type OnButton<E> = E & { currentTarget: HTMLElement };

  function lockContextMenu(event: OnButton<MouseEvent>, row: LayerRow) {
    event.preventDefault();
    const { clientX: x, clientY: y, currentTarget } = event;
    // The menu key sends this too, and not every browser then says where the button is.
    showLocks(row, currentTarget, x || y ? { x, y } : undefined);
  }

  /** Not left to the browser, because on macOS these keys open no menu. */
  function lockKeydown(event: OnButton<KeyboardEvent>, row: LayerRow) {
    if (event.key !== 'F10' || !event.shiftKey) return;
    event.preventDefault();
    showLocks(row, event.currentTarget);
  }

  let renaming = $state<string | null>(null);
  let draft = $state('');

  /** A group has no name, so a double-click on it opens or closes it. */
  function startRename(key: string) {
    const row = rowsByKey.get(key);
    if (row?.kind === 'group') toggleOpen(row.key);
    if (row?.kind !== 'item') return;
    draft = row.item.name;
    renaming = key;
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

{#snippet content(row: LayerRow)}
  {#if row.kind === 'group'}
    <span class={['grid size-7 shrink-0 place-items-center', !isShown(row) && 'opacity-50']}>
      <Group size={16} aria-hidden="true" />
    </span>
    <span class={['truncate', !isShown(row) && 'text-muted']}>{nameOf(row)}</span>
  {:else}
    {@render itemContent(row.item, row.member)}
  {/if}
{/snippet}

{#snippet itemContent(item: Item, member: boolean)}
  <span
    class={[
      'grid size-7 shrink-0 place-items-center overflow-hidden rounded-sm',
      member && 'ml-4',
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

{#snippet actions(row: LayerRow, tabindex: number)}
  {const isFree = $derived(membersOf(row).some((item) => item.lock === 'none'))}
  {const lockName = $derived(isFree ? 'Lock' : 'Unlock')}
  {const shown = $derived(isShown(row))}
  {const name = $derived(nameOf(row))}
  <!-- Not `IconButton`: hundreds of its tooltips would make the panel slow to open. -->
  <div role="gridcell">
    <button
      type="button"
      class={['ui-button ui-button-ghost ui-icon-button', shown && 'text-muted']}
      {tabindex}
      title={shown ? 'Hide' : 'Show'}
      aria-label="{shown ? 'Hide' : 'Show'} {name}"
      onclick={() => toggleVisible(row)}
    >
      {#if shown}<Eye size={16} />{:else}<EyeOff size={16} />{/if}
    </button>
  </div>
  <div role="gridcell">
    <button
      type="button"
      class={['ui-button ui-button-ghost ui-icon-button', isFree && 'text-muted']}
      {tabindex}
      title="{lockName}. Right-click or {formatKeys('Shift+F10')} for more choices."
      aria-label="{lockName} {name}"
      onclick={() => pressLock(store, idsOfRow(row))}
      oncontextmenu={(event) => lockContextMenu(event, row)}
      onkeydown={(event) => lockKeydown(event, row)}
    >
      {#if isFree}<LockOpen size={16} />{:else}<Lock size={16} />{/if}
    </button>
  </div>
  {#if row.kind === 'group'}
    <div role="gridcell">
      <button
        type="button"
        class="ui-button ui-button-ghost ui-icon-button"
        {tabindex}
        title={row.open ? 'Close' : 'Open'}
        aria-label="{row.open ? 'Close' : 'Open'} {name}"
        aria-expanded={row.open}
        onclick={() => toggleOpen(row.key)}
      >
        {#if row.open}<ChevronDown size={16} />{:else}<ChevronRight size={16} />{/if}
      </button>
    </div>
  {:else if hasGroups}
    <!-- So that the other buttons of all rows stay in line. -->
    <div role="gridcell"><span class="ui-icon-button invisible block"></span></div>
  {/if}
{/snippet}

{#if layers.length > 0}
  <SortableList
    bind:this={list}
    label="Layers"
    items={layers}
    keyOf={(row) => row.key}
    {nameOf}
    {selected}
    partsOf={(key) => (rowsByKey.get(key)?.kind === 'group' ? idsOf(key) : [])}
    onpick={pick}
    onmove={(keys, index) => {
      const rows = layers;
      store.commit('Reorder', (doc) => moveLayers(doc, rows, keys, index));
    }}
    onrename={startRename}
    onpoint={(key) =>
      (store.hovered = key !== null && rowsByKey.get(key)?.kind === 'item' ? key : null)}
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
