<script lang="ts">
  import type { Snippet } from 'svelte';

  type Props = {
    title: string;
    text?: string;
    icon?: Snippet;
    /** The action that fills the empty place. */
    children?: Snippet;
  };

  let { title, text, icon, children }: Props = $props();
</script>

<div class="flex flex-col items-center gap-2 p-6 text-center">
  {#if icon}<div class="text-muted" aria-hidden="true">{@render icon()}</div>{/if}
  <p class="text-base font-semibold">{title}</p>
  {#if text}<p class="text-muted">{text}</p>{/if}
  {#if children}<div class="mt-2">{@render children()}</div>{/if}
</div>
