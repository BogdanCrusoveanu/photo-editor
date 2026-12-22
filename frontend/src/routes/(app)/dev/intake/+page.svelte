<script lang="ts">
  // In a production build the condition is false, so the page is not bundled.
  const intake = import.meta.env.DEV ? import('./Intake.svelte') : null;
</script>

<svelte:head>
  <title>Photo intake</title>
</svelte:head>

{#if intake}
  {#await intake then { default: Intake }}
    <Intake />
  {/await}
{/if}
