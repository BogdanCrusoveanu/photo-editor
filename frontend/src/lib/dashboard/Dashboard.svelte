<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import { onMount, tick } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { DesignSummary } from '#lib/api/generated/DesignSummary.ts';
  import Button from '#lib/ui/Button.svelte';
  import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import DesignCard from './DesignCard.svelte';
  import { createDesign, DesignList, failure } from './designs.svelte.ts';

  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3';

  const list = new DesignList();
  let now = $state(Date.now());
  let creating = $state(false);
  let doomed = $state.raw<DesignSummary | null>(null);
  let confirming = $state(false);
  let root = $state<HTMLElement>();

  const empty = $derived(list.loaded && list.items.length === 0 && list.cursor === null);

  onMount(() => {
    list.load();
    const clock = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(clock);
  });

  /** Loads the next page when the end of the list comes near. */
  const loadNear: Attachment = (node) => {
    // Runs again after each page, so that a screen that is still not full loads the next one.
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    list.items;
    // A page that failed waits for the button.
    if (list.loading || list.error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) list.load();
      },
      { rootMargin: '400px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  };

  async function create() {
    creating = true;
    try {
      const { id } = await createDesign();
      await goto(resolve('/(app)/design/[id]', { id }));
    } catch (error) {
      toasts.show(failure(error));
    } finally {
      creating = false;
    }
  }

  function focusDesign(id: string | undefined) {
    const link = id && root?.querySelector<HTMLElement>(`[data-design="${id}"]`);
    (link || root?.querySelector<HTMLElement>('[data-new]'))?.focus();
  }

  async function duplicate(design: DesignSummary) {
    try {
      const copy = await list.duplicate(design.id);
      toasts.show('Design duplicated');
      await tick();
      focusDesign(copy.id);
    } catch (error) {
      toasts.show(failure(error));
    }
  }

  async function remove() {
    if (!doomed) return;
    const { id } = doomed;
    const index = list.items.findIndex((design) => design.id === id);
    try {
      await list.remove(id);
      toasts.show('Design deleted');
      await tick();
      // The card that had the focus is gone: go to the one that took its place.
      focusDesign((list.items[index] ?? list.items[index - 1])?.id);
    } catch (error) {
      toasts.show(failure(error));
    }
  }
</script>

{#snippet actions()}
  <div class="flex flex-wrap justify-center gap-2">
    <Button variant="primary" loading={creating} onclick={create} data-new>
      <Plus size={16} aria-hidden="true" />New design
    </Button>
    <a class="ui-button" href={resolve('png')}>PNG creator</a>
  </div>
{/snippet}

<main class="mx-auto flex max-w-6xl flex-col gap-4 p-4" bind:this={root}>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h1 class="text-xl font-semibold">Designs</h1>
    {#if !empty}{@render actions()}{/if}
  </div>

  {#if empty}
    <EmptyState title="You have no designs yet.">{@render actions()}</EmptyState>
  {:else if !list.loaded && list.error}
    <EmptyState title="Your designs did not load" text={list.error}>
      <Button onclick={() => list.load()}>Try again</Button>
    </EmptyState>
  {:else if !list.loaded}
    <div class={grid} role="status" aria-label="Loading designs">
      {#each { length: 6 }, index (index)}
        <div class="animate-pulse rounded-panel border border-border bg-panel">
          <div class="aspect-square"></div>
          <div class="h-16 border-t border-border"></div>
        </div>
      {/each}
    </div>
  {:else}
    <ul class={grid}>
      {#each list.items as design (design.id)}
        <li class="min-w-0">
          <DesignCard
            {design}
            {now}
            onrename={(name) => list.rename(design.id, name)}
            onduplicate={() => duplicate(design)}
            ondelete={() => {
              doomed = design;
              confirming = true;
            }}
          />
        </li>
      {/each}
    </ul>

    {#if list.cursor !== null}
      <div class="flex flex-col items-center gap-2" {@attach loadNear}>
        {#if list.error}<p class="text-danger" role="alert">{list.error}</p>{/if}
        <Button loading={list.loading} onclick={() => list.load()}>Load more</Button>
      </div>
    {/if}
  {/if}
</main>

<ConfirmDialog
  bind:open={confirming}
  title="Delete design?"
  message="“{doomed?.name}” will be deleted for good. This cannot be undone."
  confirmLabel="Delete design"
  onconfirm={remove}
/>
