<script lang="ts">
  // A photo of a design in the PNG creator. "Apply" goes back and swaps it there.

  import { onDestroy } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { ApiError } from '#lib/api/client.ts';
  import Workspace from '#lib/cutout/Workspace.svelte';
  import { applyEdit, EditError, openPhoto, type Editing } from '#lib/editor/editPhoto.ts';
  import { ExportError } from '#lib/editor/export/errors.ts';
  import Button from '#lib/ui/Button.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';

  let { designId, itemId }: { designId: string; itemId: string } = $props();

  let editing = $state.raw<Editing | null>(null);
  let problem = $state.raw<EditError | null>(null);
  let applying = $state(false);

  const design = $derived(resolve('/design/[id]', { id: designId }));
  // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above
  const back = () => goto(design, { replace: true });

  /** Leaving the page in any way gives up what is being saved. */
  const left = new AbortController();
  onDestroy(() => left.abort());
  function cancel() {
    left.abort();
    void back();
  }

  async function open() {
    problem = null;
    try {
      editing = await openPhoto(designId, itemId);
    } catch (error) {
      if (!(error instanceof EditError)) throw error;
      problem = error;
    }
  }

  async function apply() {
    if (!editing || applying) return;
    applying = true;
    try {
      await applyEdit(editing, left.signal);
      await back();
    } catch (error) {
      if (left.signal.aborted) return;
      const known = error instanceof ExportError || error instanceof ApiError;
      if (!known) console.error(error);
      toasts.show(known ? error.message : 'The cutout could not be applied. Try again.');
    }
    applying = false;
  }

  // The page is built again for another photo, so once is enough.
  open();
</script>

{#if editing}
  <Workspace
    session={editing.session}
    opened={editing.opened}
    forDesign={{ applying, onapply: apply, oncancel: cancel }}
  />
{:else}
  <div class="m-auto p-6">
    {#if problem}
      <EmptyState title="The photo could not be opened" text={problem.message}>
        <div class="flex flex-wrap justify-center gap-2">
          {#if problem.retryable}<Button variant="primary" onclick={open}>Try again</Button>{/if}
          <Button onclick={back}>Back to the design</Button>
        </div>
      </EmptyState>
    {:else}
      <Spinner label="Opening the photo" />
    {/if}
  </div>
{/if}
