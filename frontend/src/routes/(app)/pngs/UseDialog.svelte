<script lang="ts">
  // Asks which design gets the PNG: a new one, or one of the latest. The editor then adds it.

  import Plus from '@lucide/svelte/icons/plus';
  import { tick, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { get } from '#lib/api/client.ts';
  import type { Asset } from '#lib/api/generated/Asset.ts';
  import type { DesignPage } from '#lib/api/generated/DesignPage.ts';
  import type { DesignSummary } from '#lib/api/generated/DesignSummary.ts';
  import { failure } from '#lib/dashboard/designs.svelte.ts';
  import ShapeDrawing from '#lib/dashboard/ShapeDrawing.svelte';
  import { leavePng } from '#lib/library/use.ts';
  import NewDesignForm from '#lib/newdesign/NewDesignForm.svelte';
  import Button from '#lib/ui/Button.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';

  let { open = $bindable(), png }: { open: boolean; png: Asset | null } = $props();

  const LATEST = 5;

  let creating = $state(false);
  let designs = $state.raw<DesignSummary[] | null>(null);
  let error = $state('');
  let form = $state<HTMLElement>();
  let asked = 0;

  async function load() {
    const mine = ++asked;
    designs = null;
    error = '';
    try {
      const page = await get<DesignPage>(`/api/designs?limit=${LATEST}`);
      if (mine === asked) designs = page.items;
    } catch (cause) {
      if (mine === asked) error = failure(cause);
    }
  }

  $effect(() => {
    if (!open) return;
    untrack(() => {
      creating = false;
      void load();
    });
  });

  async function create() {
    creating = true;
    await tick();
    form?.querySelector<HTMLElement>('input:checked')?.focus();
  }

  function use(id: string) {
    if (png) leavePng(id, png);
    void goto(resolve('/design/[id]', { id }));
  }
</script>

<Dialog bind:open title={creating ? 'New design' : `Use “${png?.name}” in a design`}>
  {#if creating}
    <div bind:this={form}>
      <NewDesignForm oncreated={(id) => png && leavePng(id, png)} />
    </div>
  {:else}
    <div class="flex flex-col gap-3">
      <Button variant="primary" onclick={create}>
        <Plus size={16} aria-hidden="true" />New design
      </Button>
      {#if error}
        <p class="text-danger" role="alert">{error}</p>
        <Button onclick={load}>Try again</Button>
      {:else if !designs}
        <div class="flex justify-center"><Spinner label="Loading your designs" /></div>
      {:else if designs.length > 0}
        <h3 class="ui-label">Latest designs</h3>
        <ul class="flex flex-col gap-1">
          {#each designs as design (design.id)}
            <li>
              <Button class="w-full !justify-start" onclick={() => use(design.id)}>
                <span class="size-5 shrink-0">
                  <ShapeDrawing shape={design.shape} width={design.width} height={design.height} />
                </span>
                <span class="truncate">{design.name}</span>
                <span class="ml-auto shrink-0 text-xs text-muted tabular-nums">
                  {design.width} × {design.height} px
                </span>
              </Button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</Dialog>
