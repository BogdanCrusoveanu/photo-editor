<script lang="ts">
  // The most used actions, above the selection. It also shows the size or angle during a drag.

  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Copy from '@lucide/svelte/icons/copy';
  import Crop from '@lucide/svelte/icons/crop';
  import Eraser from '@lucide/svelte/icons/eraser';
  import Expand from '@lucide/svelte/icons/expand';
  import ImageIcon from '@lucide/svelte/icons/image';
  import Lock from '@lucide/svelte/icons/lock';
  import LockOpen from '@lucide/svelte/icons/lock-open';
  import PencilLine from '@lucide/svelte/icons/pencil-line';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Type from '@lucide/svelte/icons/type';
  import type { Component } from 'svelte';
  import { normalizeAngle, rotatedBounds, uniteBoxes } from '#lib/doc/geometry.ts';
  import { areLocked } from '#lib/doc/ops.ts';
  import IconButton from '#lib/ui/IconButton.svelte';
  import Menu from '#lib/ui/Menu.svelte';
  import {
    commands,
    cutoutCommands,
    isCutoutBusy,
    lockChoices,
    lockLabel,
    selectedPhoto,
    selectedText,
    type Command,
    type CommandId,
    type Shell
  } from './commands.ts';
  import { barPosition } from './floating.ts';
  import { keysOf } from './shortcuts.ts';
  import { getEditor } from './store.svelte.ts';

  let { shell }: { shell: Shell } = $props();

  const store = getEditor();

  const CUTOUT_ICONS = {
    removeBackground: Eraser,
    restoreBackground: ImageIcon,
    editCutout: PencilLine
  };
  /** The other ones are in the menu of the photo and in the properties: a phone has no room here. */
  const cutoutCommand = $derived(cutoutCommands(store, shell)[0]);

  let lockPart = $state<HTMLElement>();
  /** Whether a lock was chosen since the menu was opened. */
  let chosen = false;
  const locks = $derived(
    lockChoices(store, store.selection, () => {
      chosen = true;
    })
  );

  /** The button of the menu would open it again with the arrow keys, which now are for the item. */
  function locksClosed(event: Event) {
    if (!chosen) return;
    event.preventDefault();
    lockPart?.querySelector('button')?.focus();
  }

  let width = $state(0);
  let height = $state(0);
  let barWidth = $state(0);
  let barHeight = $state(0);
  let labelWidth = $state(0);
  let labelHeight = $state(0);

  /** The box around the selection, in CSS pixels of the canvas. */
  const selection = $derived.by(() => {
    if (store.live || store.tool !== 'select' || store.mode.kind !== 'normal') return null;
    const { zoom, x, y } = store.view;
    const selected = new Set(store.selection);
    const items = store.doc.items.filter((item) => item.visible && selected.has(item.id));
    const box = uniteBoxes(items.map(rotatedBounds));
    return box && { x: x + box.x * zoom, y: y + box.y * zoom, w: box.w * zoom, h: box.h * zoom };
  });

  const position = $derived(
    selection && barPosition(selection, { width: barWidth, height: barHeight }, { width, height })
  );

  const label = $derived.by(() => {
    const { live } = store;
    if (!live) return null;
    const size = `${Math.round(live.w)} × ${Math.round(live.h)}`;
    // Never -0° or -180°.
    const angle = `${normalizeAngle(Math.round(live.rotation)) || 0}°`;
    if (live.kind === 'resize') return size;
    if (live.kind === 'rotate') return angle;
    return live.kind === 'pinch' ? `${size} · ${angle}` : null;
  });
</script>

{#snippet button(id: CommandId, Icon: Component<{ size?: number }>, label?: string, busy = false)}
  {const command: Command = $derived(commands[id])}
  <IconButton
    label={label ?? command.label}
    shortcut={keysOf(id)}
    disabled={busy || !command.isEnabled(store)}
    onclick={() => command.run(store, shell)}
  >
    <Icon size={16} />
  </IconButton>
{/snippet}

<div
  class="pointer-events-none absolute inset-0 overflow-hidden"
  bind:clientWidth={width}
  bind:clientHeight={height}
>
  {#if position}
    <div
      class="pointer-events-auto absolute flex w-max gap-1 rounded-panel border border-border bg-panel p-1 shadow-(--shadow-popup)"
      style:left="{position.x}px"
      style:top="{position.y}px"
      role="toolbar"
      aria-label="Selection"
      bind:offsetWidth={barWidth}
      bind:offsetHeight={barHeight}
    >
      {#if selectedPhoto(store)}
        {@render button('adjustPhoto', Crop)}
        {@render button('fillDesign', Expand)}
        {#if cutoutCommand}
          {@render button(
            cutoutCommand,
            CUTOUT_ICONS[cutoutCommand],
            undefined,
            isCutoutBusy(store, shell)
          )}
        {/if}
      {/if}
      {#if selectedText(store)}
        {@render button('editText', Type)}
      {/if}
      <div class="flex" bind:this={lockPart}>
        {@render button(
          'toggleLock',
          areLocked(store.doc, store.selection) ? Lock : LockOpen,
          lockLabel(store, store.selection)
        )}
        <Menu
          label="Lock choices"
          class="not-pointer-coarse:!w-5"
          items={[locks]}
          onopen={() => (chosen = false)}
          oncloseautofocus={locksClosed}
        >
          {#snippet icon()}<ChevronDown size={12} />{/snippet}
        </Menu>
      </div>
      {@render button('duplicate', Copy)}
      {@render button('delete', Trash2)}
    </div>
  {/if}

  {#if label && store.live}
    <output
      class="absolute rounded-control border border-border bg-panel px-2 py-0.5 text-xs whitespace-nowrap tabular-nums"
      style:left="{Math.max(0, Math.min(store.live.pointer.x + 16, width - labelWidth))}px"
      style:top="{Math.max(0, Math.min(store.live.pointer.y + 16, height - labelHeight))}px"
      bind:offsetWidth={labelWidth}
      bind:offsetHeight={labelHeight}
    >
      {label}
    </output>
  {/if}
</div>
