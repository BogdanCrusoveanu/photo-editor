<script lang="ts">
  // Loads the design, and says why when there is no editor to show.

  import { resolve } from '$app/paths';
  import { APP_NAME } from '#lib/app.ts';
  import EditorShell from '#lib/editor/EditorShell.svelte';
  import { openDesign, type Opened } from '#lib/editor/open.ts';
  import Button from '#lib/ui/Button.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';

  let { id }: { id: string } = $props();

  let opened = $state.raw<Opened>();

  async function open() {
    opened = undefined;
    opened = await openDesign(id);
  }

  /** What is shown instead of the editor. */
  const problem = $derived.by(() => {
    switch (opened?.state) {
      case 'notFound':
        return { title: 'Design not found', text: 'It may have been deleted.' };
      case 'newer':
        return { title: 'This design was made with a newer version. Reload the page.' };
      case 'failed':
        return { title: 'The design could not be opened', text: opened.message };
    }
  });

  // The page is built again for another id, so once is enough.
  open();
</script>

<!-- The editor sets its own title, with the name of the design. -->
<svelte:head>
  {#if opened?.state !== 'ready'}
    <title>Design · {APP_NAME}</title>
  {/if}
</svelte:head>

{#if opened?.state === 'ready'}
  <EditorShell design={opened.design} doc={opened.doc} />
{:else}
  <main class="flex min-h-dvh items-center justify-center p-4">
    {#if !opened}
      <Spinner label="Opening the design" />
    {:else if problem}
      <EmptyState {...problem}>
        <div class="flex flex-wrap justify-center gap-2">
          {#if opened.state === 'newer'}
            <Button variant="primary" onclick={() => location.reload()}>Reload</Button>
          {:else if opened.state === 'failed'}
            <Button variant="primary" onclick={open}>Try again</Button>
          {/if}
          <a class="ui-button" href={resolve('/(app)')}>Back to designs</a>
        </div>
      </EmptyState>
    {/if}
  </main>
{/if}
