<script lang="ts">
  // The properties of the selection, or of the design when nothing is selected.

  import { itemsOf } from '#lib/doc/ops.ts';
  import type { Shell } from '../commands.ts';
  import { getEditor } from '../store.svelte.ts';
  import { sections } from './sections.ts';

  let { shell }: { shell: Shell } = $props();

  const store = getEditor();

  const items = $derived(itemsOf(store.doc, store.selection));
  const shown = $derived(sections.filter((section) => section.appliesTo(items)));

  let panel: HTMLElement;

  /**
   * The canvas keeps the focus where it is, so a field is left here, before a press there does
   * anything: what was typed belongs to the items as they are now.
   */
  function leave(event: PointerEvent) {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLInputElement) || !panel.contains(focused)) return;
    if (!panel.contains(event.target as Node)) focused.blur();
  }
</script>

<svelte:window onpointerdowncapture={leave} />

<div bind:this={panel} class="flex flex-col gap-4">
  {#if items.length > 1}
    <p class="text-muted">{items.length} selected</p>
  {/if}
  <!-- New fields for another selection, so that nothing typed or slid goes on in it. -->
  {#key store.selection.join()}
    {#each shown as section (section.id)}
      <section.component {items} {shell} />
    {/each}
  {/key}
</div>
