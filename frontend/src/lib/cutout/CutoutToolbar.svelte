<script lang="ts">
  // Removing the background, and what can be changed about the edge afterwards.

  import Eraser from '@lucide/svelte/icons/eraser';
  import { onDestroy } from 'svelte';
  import { ApiError } from '#lib/api/client.ts';
  import Button from '#lib/ui/Button.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { cutoutAvailable, getMask } from './autoMask.ts';
  import { MAX_SHIFT, MAX_SOFT, type Edges } from './edges.ts';
  import type { CutoutSession } from './session.svelte.ts';

  type Props = {
    session: CutoutSession;
    /** Whether the picture as it was is shown next to the result. */
    compare: boolean;
    /** Whether the background is being removed. */
    removing?: boolean;
  };

  let { session, compare = $bindable(), removing = $bindable(false) }: Props = $props();

  let available = $state(true);
  /** The request that is on its way. */
  let request = $state.raw<AbortController | null>(null);
  let problem = $state<string | null>(null);

  cutoutAvailable().then((answer) => (available = answer));
  // Another image gets another toolbar, so an answer for this one is dropped.
  onDestroy(() => request?.abort());

  async function remove() {
    const mine = new AbortController();
    request = mine;
    removing = true;
    problem = null;
    try {
      const mask = await getMask(session.source, mine.signal);
      if (mine.signal.aborted) return;
      if (session.cutOut(mask)) {
        toasts.show('Background removed', { label: 'Undo', run: () => session.undo() });
      }
    } catch (error) {
      if (mine.signal.aborted) return;
      if (error instanceof ApiError && error.code === 'CUTOUT_UNAVAILABLE') {
        available = false;
      } else {
        if (!(error instanceof ApiError)) console.error(error);
        problem =
          error instanceof ApiError
            ? error.message
            : 'The background could not be removed. Try again.';
      }
    }
    request = null;
    removing = false;
  }

  function cancel() {
    request?.abort();
    request = null;
    removing = false;
  }

  const edges = $derived(session.values.edges);
  const set = (patch: Partial<Edges>) => session.preview({ edges: { ...edges, ...patch } });
  const events = { oncommit: () => session.commit(), oncancel: () => session.cancel() };
  const pixels = (value: number) => `${value} px`;
</script>

<div class="flex flex-col gap-2 border-b border-border pb-3">
  {#if !available}
    <p class="text-sm text-muted">
      Removing the background is not available on this server. Erase it with the brush or the wand
      instead.
    </p>
  {:else if request}
    <div class="flex items-center gap-2">
      <p class="flex flex-1 items-center gap-2" role="status">
        <Spinner size={16} /> Removing the background…
      </p>
      <Button onclick={cancel}>Cancel</Button>
    </div>
  {:else}
    <Button variant={session.isCut ? 'secondary' : 'primary'} onclick={remove}>
      <Eraser size={16} aria-hidden="true" />
      Remove background
    </Button>
    <p class="text-xs text-muted">
      A small copy of the photo is sent to this server and not stored.
    </p>
    {#if problem}
      <div class="flex flex-col items-start gap-2" role="alert">
        <p class="text-sm">{problem}</p>
        <Button onclick={remove}>Try again</Button>
      </div>
    {/if}
  {/if}

  {#if session.isCut}
    <Slider
      label="Soft edge"
      max={MAX_SOFT}
      defaultValue={0}
      format={pixels}
      value={edges.soft}
      onpreview={(soft) => set({ soft })}
      {...events}
    />
    <Slider
      label="Shrink or grow"
      min={-MAX_SHIFT}
      max={MAX_SHIFT}
      defaultValue={0}
      format={pixels}
      value={edges.shift}
      onpreview={(shift) => set({ shift })}
      {...events}
    />
    <div class="flex items-center justify-between gap-2">
      <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
        <input type="checkbox" aria-keyshortcuts="x" bind:checked={compare} />
        Before and after
      </label>
      <span class="text-xs text-muted" aria-hidden="true">or hold X</span>
    </div>
  {/if}
</div>
