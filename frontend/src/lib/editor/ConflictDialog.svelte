<script lang="ts">
  // Asks what to do when the design was changed or deleted outside this tab.

  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { failure } from '#lib/dashboard/designs.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import type { Autosave } from './autosave.svelte.ts';

  type Props = { autosave: Autosave; name: string };
  let { autosave, name }: Props = $props();

  let busy = $state<'load' | 'copy' | null>(null);
  let problem = $state('');

  const deleted = $derived(autosave.conflict === 'deleted');

  async function run(action: 'load' | 'copy', work: () => Promise<void>) {
    busy = action;
    problem = '';
    try {
      await work();
    } catch (error) {
      problem = failure(error);
    } finally {
      busy = null;
    }
  }

  function show(open: boolean) {
    autosave.asking = open;
    // An old failure says nothing about the next try.
    if (!open) problem = '';
  }

  const load = () =>
    run('load', async () => {
      const opened = await autosave.loadOther();
      if (opened.state === 'failed') problem = opened.message;
      if (opened.state === 'newer') {
        problem =
          'The other version was made with a newer version of the app. Keep yours as a copy.';
      }
    });

  const copy = () =>
    run('copy', async () => {
      const id = await autosave.keepCopy(name);
      await goto(resolve('/design/[id]', { id }));
    });
</script>

<Dialog
  bind:open={() => autosave.asking, show}
  title={deleted ? 'This design was deleted' : 'This design was changed in another tab'}
  description={deleted
    ? 'Your version is only in this tab now. Keep it as a new design to go on.'
    : 'Load the other version, and Undo brings yours back. Or keep yours as a new design.'}
>
  {#if problem}<p class="mb-3 text-danger" role="alert">{problem}</p>{/if}
  <div class="flex flex-wrap justify-end gap-2">
    {#if !deleted}
      <Button loading={busy === 'load'} disabled={busy !== null} onclick={load}>
        Load the other version
      </Button>
    {/if}
    <Button variant="primary" loading={busy === 'copy'} disabled={busy !== null} onclick={copy}>
      Keep mine as a copy
    </Button>
  </div>
</Dialog>
