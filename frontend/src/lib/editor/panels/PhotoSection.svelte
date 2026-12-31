<script lang="ts">
  // The shape of the selected photo or empty frame, and how the photo fits into it.

  import { canEdit } from '#lib/doc/ops.ts';
  import type { PhotoItem } from '#lib/doc/types.ts';
  import Button from '#lib/ui/Button.svelte';
  import {
    commands,
    cutoutCommands,
    isCutoutBusy,
    type Command,
    type CommandId
  } from '../commands.ts';
  import { getEditor } from '../store.svelte.ts';
  import type { SectionProps } from './sections.ts';
  import ShapeSettings from './ShapeSettings.svelte';

  let { items, shell }: SectionProps = $props();

  /** The one photo or empty frame that this section is shown for. */
  const frame = $derived(items[0] as PhotoItem);

  const store = getEditor();

  const editable = $derived(canEdit(frame));
</script>

{#snippet button(id: CommandId, pressed?: boolean, busy = false)}
  {const command: Command = $derived(commands[id])}
  <Button
    class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:text-accent"
    aria-pressed={pressed}
    disabled={busy || !command.isEnabled(store)}
    onclick={() => command.run(store, shell)}
  >
    {command.label}
  </Button>
{/snippet}

<div class="flex flex-col gap-4" title={editable ? undefined : 'Locked. Unlock to change it.'}>
  <ShapeSettings item={frame} />

  <div role="group" aria-label="Photo in the shape">
    <h3 class="ui-label mb-1">Photo in the shape</h3>
    {#if frame.content}
      <div class="flex flex-wrap gap-1">
        {@render button('fillFrame', frame.content.fit === 'cover')}
        {@render button('fitInFrame', frame.content.fit === 'contain')}
        {@render button('resetPosition')}
        {@render button('matchRatio')}
        {@render button('adjustPhoto', store.adjusting !== null)}
      </div>
    {:else}
      <Button disabled={!editable} onclick={() => shell.replacePhoto(frame.id)}>Add a photo</Button>
    {/if}
  </div>

  {#if frame.content}
    <div role="group" aria-label="Background">
      <h3 class="ui-label mb-1">Background</h3>
      <div class="flex flex-wrap gap-1">
        {#each cutoutCommands(store, shell) as id (id)}
          {@render button(id, undefined, isCutoutBusy(store, shell))}
        {/each}
      </div>
    </div>
  {/if}
</div>
