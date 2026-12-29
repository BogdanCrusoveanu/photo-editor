<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Hand from '@lucide/svelte/icons/hand';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import Redo from '@lucide/svelte/icons/redo-2';
  import Undo from '@lucide/svelte/icons/undo-2';
  import { mergeProps } from 'bits-ui';
  import { tick } from 'svelte';
  import { resolve } from '$app/paths';
  import Button from '#lib/ui/Button.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import Menu, { type MenuItem } from '#lib/ui/Menu.svelte';
  import Tooltip from '#lib/ui/Tooltip.svelte';
  import type { Autosave } from './autosave.svelte.ts';
  import { commands, type Command, type CommandId, type Shell } from './commands.ts';
  import SaveState from './SaveState.svelte';
  import { keysOf } from './shortcuts.ts';
  import { getEditor } from './store.svelte.ts';

  type Props = {
    name: string;
    onrename: (name: string) => void;
    /** Whether there is little room, which leaves some buttons to the zoom menu. */
    narrow: boolean;
    autosave: Autosave;
    shell: Shell;
  };

  let { name, onrename, narrow, autosave, shell }: Props = $props();

  const store = getEditor();

  /** "Move" becomes "Undo move". */
  const titled = (verb: string, action: string | undefined) =>
    action ? `${verb} ${action[0]!.toLowerCase()}${action.slice(1)}` : verb;

  function entry(
    id: CommandId,
    label: string = commands[id].label
  ): Exclude<MenuItem, 'separator'> {
    const command: Command = commands[id];
    return {
      label,
      shortcut: keysOf(id),
      disabled: !command.isEnabled(store),
      onselect: () => command.run(store, shell)
    };
  }

  /** The hand button goes back to the select tool when it is pressed again. */
  const otherTool = $derived(store.tool === 'hand' ? 'selectTool' : 'handTool');
  const percent = $derived(`${Math.round(store.view.zoom * 100)}%`);
  const zooms = $derived<MenuItem[]>([
    entry('zoomIn'),
    entry('zoomOut'),
    'separator',
    { label: '50%', onselect: () => shell.zoomTo(0.5) },
    entry('zoomFull', '100%'),
    { label: '200%', onselect: () => shell.zoomTo(2) },
    'separator',
    entry('zoomFit', 'Fit'),
    ...(narrow ? ['separator' as const, entry(otherTool)] : [])
  ]);
  /** Whether the help was chosen in the menu that is closing. */
  let helpNext = false;
  const more = $derived<MenuItem[]>([
    entry('selectAll'),
    entry('save'),
    'separator',
    { ...entry('showShortcuts'), onselect: () => (helpNext = true) }
  ]);

  /**
   * Opens the help only once the menu's button has the focus again. The help then takes it from
   * there, and gives it back there.
   */
  function moreClosed() {
    if (!helpNext) return;
    helpNext = false;
    queueMicrotask(() => commands.showShortcuts.run(store, shell));
  }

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
      shortcut={keysOf('undo')}
      disabled={!commands.undo.isEnabled(store)}
      onclick={() => commands.undo.run(store)}
    >
      <Undo size={16} />
    </IconButton>
    <IconButton
      label={titled('Redo', store.redoLabel)}
      shortcut={keysOf('redo')}
      disabled={!commands.redo.isEnabled(store)}
      onclick={() => commands.redo.run(store)}
    >
      <Redo size={16} />
    </IconButton>
  </div>

  <div class="flex items-center">
    {#if !narrow}
      <!-- Off during a drag on the canvas, but it does not blink with each one. -->
      <IconButton
        class="disabled:opacity-100"
        label={commands.handTool.label}
        shortcut={keysOf('handTool')}
        pressed={store.tool === 'hand'}
        disabled={!commands[otherTool].isEnabled(store)}
        onclick={() => commands[otherTool].run(store)}
      >
        <Hand size={16} />
      </IconButton>
      <IconButton
        label={commands.zoomOut.label}
        shortcut={keysOf('zoomOut')}
        onclick={() => commands.zoomOut.run(store, shell)}
      >
        <Minus size={16} />
      </IconButton>
    {/if}
    <Menu label={percent} name="Zoom, {percent}" class="min-w-16 tabular-nums" items={zooms} />
    {#if !narrow}
      <IconButton
        label={commands.zoomIn.label}
        shortcut={keysOf('zoomIn')}
        onclick={() => commands.zoomIn.run(store, shell)}
      >
        <Plus size={16} />
      </IconButton>
      <Tooltip text={commands.zoomFit.label} shortcut={keysOf('zoomFit')}>
        {#snippet trigger(props)}
          <Button
            {...mergeProps(props, { onclick: () => commands.zoomFit.run(store, shell) })}
            variant="ghost"
          >
            Fit
          </Button>
        {/snippet}
      </Tooltip>
    {/if}
  </div>

  <!-- A phone has no room for it beside the name, and hardly ever a keyboard. -->
  <Menu label="More" class="max-sm:hidden" items={more} oncloseautofocus={moreClosed}>
    {#snippet icon()}<Ellipsis size={16} />{/snippet}
  </Menu>

  <Tooltip text={commands.export.label} shortcut={keysOf('export')}>
    {#snippet trigger(props)}
      <Button
        {...mergeProps(props, { onclick: () => commands.export.run(store, shell) })}
        variant="primary"
      >
        Export
      </Button>
    {/snippet}
  </Tooltip>
</header>
