<script lang="ts">
  // Holds the place of the editor, so that a design can be opened before it exists (story 042).

  import { resolve } from '$app/paths';
  import { APP_NAME } from '#lib/app.ts';
  import EmptyState from '#lib/ui/EmptyState.svelte';
</script>

<svelte:head>
  <title>Design · {APP_NAME}</title>
</svelte:head>

<main class="p-4">
  <EmptyState title="The editor is not built yet" text="Your design is saved.">
    <a class="ui-button" href={resolve('/(app)')}>Back to designs</a>
  </EmptyState>
</main>
