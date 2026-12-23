<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Redo from '@lucide/svelte/icons/redo-2';
  import Undo from '@lucide/svelte/icons/undo-2';
  import { tick } from 'svelte';
  import { resolve } from '$app/paths';
  import Button from '#lib/ui/Button.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import Menu, { type MenuItem } from '#lib/ui/Menu.svelte';
  import type { Autosave } from './autosave.svelte.ts';
  import { commands } from './commands.ts';
  import SaveState from './SaveState.svelte';
  import { getEditor } from './store.svelte.ts';

  type Props = {
    name: string;
    onrename: (name: string) => void;
    onzoom: (zoom: number) => void;
    onfit: () => void;
    /** Whether there is little room, which leaves some buttons to the zoom menu. */
    narrow: boolean;
    autosave: Autosave;
  };

  let { name, onrename, onzoom, onfit, narrow, autosave }: Props = $props();

  const store = getEditor();
  const ZOOM_STEP = 1.25;

  /** "Move" becomes "Undo move". */
  const titled = (verb: string, action: string | undefined) =>
    action ? `${verb} ${action[0]!.toLowerCase()}${action.slice(1)}` : verb;

  const zoomIn = () => onzoom(store.view.zoom * ZOOM_STEP);
  const zoomOut = () => onzoom(store.view.zoom / ZOOM_STEP);
  const percent = $derived(`${Math.round(store.view.zoom * 100)}%`);
  const zooms: MenuItem[] = [
    { label: 'Zoom in', onselect: zoomIn },
    { label: 'Zoom out', onselect: zoomOut },
    'separator',
    { label: '50%', onselect: () => onzoom(0.5) },
    { label: '100%', onselect: () => onzoom(1) },
    { label: '200%', onselect: () => onzoom(2) },
    'separator',
    { label: 'Fit', onselect: () => onfit() }
  ];

  let renaming = $state(false);
  let draft = $state('');
  let nameButton = $state<HTMLButtonElement>();

  function startRename() {
    draft = name;
    renaming = true;
  }

  /** `refocus` is false when the focus has already gone somewhere else. */
  async function stopRename(save: boolean, refocus: boolean) {
    if (!renaming) return;
    renaming = false;
    const next = draft.trim();
    if (save && next && next !== name) onrename(next);
    if (!refocus) return;
    await tick();
    nameButton?.focus();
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
</script>

<header class="flex h-13 shrink-0 items-center gap-2 border-b border-border bg-panel px-2">
  <a class="ui-button ui-button-ghost !gap-1 !px-2" href={resolve('/(app)')}>
    <ChevronLeft size={16} aria-hidden="true" />
    <span class={[narrow && 'sr-only']}>Designs</span>
  </a>

  <div class="flex min-w-0 flex-1 items-center gap-2">
    {#if renaming}
      <input
        class="ui-input min-w-0 max-w-64"
        aria-label="Design name"
        maxlength="120"
        bind:value={draft}
        onkeydown={keydown}
        onblur={() => stopRename(true, false)}
        {@attach edit}
      />
    {:else}
      <!-- On a phone there is no room for the name and a problem. -->
      <button
        bind:this={nameButton}
        type="button"
        class={[
          'ui-button ui-button-ghost min-w-0 shrink-[99] !px-2 font-semibold',
          autosave.problem && 'max-sm:hidden'
        ]}
        title="Rename"
        onclick={startRename}
      >
        <span class="truncate">{name}</span>
      </button>
    {/if}
    <SaveState {autosave} />
  </div>

  <div class="flex">
    <IconButton
      label={titled('Undo', store.undoLabel)}
      disabled={!commands.undo.isEnabled(store)}
      onclick={() => commands.undo.run(store)}
    >
      <Undo size={16} />
    </IconButton>
    <IconButton
      label={titled('Redo', store.redoLabel)}
      disabled={!commands.redo.isEnabled(store)}
      onclick={() => commands.redo.run(store)}
    >
      <Redo size={16} />
    </IconButton>
  </div>

  <div class="flex items-center">
    {#if !narrow}
      <IconButton label="Zoom out" onclick={zoomOut}><Minus size={16} /></IconButton>
    {/if}
    <Menu label={percent} name="Zoom, {percent}" class="min-w-16 tabular-nums" items={zooms} />
    {#if !narrow}
      <IconButton label="Zoom in" onclick={zoomIn}><Plus size={16} /></IconButton>
      <Button variant="ghost" onclick={onfit}>Fit</Button>
    {/if}
  </div>

  <!-- Story 070 makes it work. -->
  <Button variant="primary" disabled>Export</Button>
</header>
