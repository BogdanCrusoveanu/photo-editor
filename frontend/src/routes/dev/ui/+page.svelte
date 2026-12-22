<script lang="ts">
  // In a production build the condition is false, so the gallery is not bundled.
  const gallery = import.meta.env.DEV ? import('./Gallery.svelte') : null;
</script>

<svelte:head>
  <title>Components</title>
</svelte:head>

{#if gallery}
  {#await gallery then { default: Gallery }}
    <Gallery />
  {/await}
{/if}
