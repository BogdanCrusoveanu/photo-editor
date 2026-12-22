<script lang="ts">
  import { Tooltip } from 'bits-ui';
  import type { Snippet } from 'svelte';

  type Props = {
    text: string;
    shortcut?: string;
    /** Spread the attributes onto the element the tooltip describes. */
    trigger: Snippet<[Record<string, unknown>]>;
  };

  let { text, shortcut, trigger }: Props = $props();
</script>

<Tooltip.Provider delayDuration={400}>
  <Tooltip.Root>
    <Tooltip.Trigger>
      {#snippet child({ props })}
        {@render trigger(props)}
      {/snippet}
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content sideOffset={6} class="ui-popup !px-2 text-xs">
        {text}
        {#if shortcut}<kbd class="ml-2 text-muted">{shortcut}</kbd>{/if}
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
</Tooltip.Provider>
