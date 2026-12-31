<script lang="ts">
  // The PNG creator: for an image of its own, for one of My PNGs (`?from=…`), or for a photo of a
  // design (`?design=…&item=…`).

  import { page } from '$app/state';
  import { APP_NAME } from '#lib/app.ts';
  import Create from './Create.svelte';
  import Edit from './Edit.svelte';

  const designId = $derived(page.url.searchParams.get('design'));
  const itemId = $derived(page.url.searchParams.get('item'));
  const from = $derived(page.url.searchParams.get('from'));
</script>

<svelte:head>
  <title>PNG creator · {APP_NAME}</title>
</svelte:head>

{#if designId && itemId}
  <!-- As high as the window without the bar above, so that only the parts inside scroll. -->
  <main class="flex h-[calc(100dvh-var(--header-h))] flex-col">
    <h1 class="sr-only">Edit cutout</h1>
    {#key `${designId} ${itemId}`}
      <Edit {designId} {itemId} />
    {/key}
  </main>
{:else}
  {#key from}
    <Create {from} />
  {/key}
{/if}
