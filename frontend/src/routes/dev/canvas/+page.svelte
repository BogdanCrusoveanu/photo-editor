<script lang="ts">
  // In a production build the condition is false, so the page is not bundled.
  const demo = import.meta.env.DEV ? import('./Demo.svelte') : null;
</script>

<svelte:head>
  <title>Canvas</title>
</svelte:head>

{#if demo}
  {#await demo then { default: Demo }}
    <Demo />
  {/await}
{/if}
