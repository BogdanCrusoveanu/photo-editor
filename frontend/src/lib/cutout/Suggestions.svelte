<script lang="ts">
  // What could be cut out: small previews to choose from, above the picture.

  import Button from '#lib/ui/Button.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import { grown } from './boxes.ts';
  import type { Pixels } from './compose.ts';
  import { paint } from './files.ts';
  import type { Item, Suggesting } from './suggesting.svelte.ts';

  type Props = {
    suggesting: Suggesting;
    source: Pixels;
    /** Cuts out the one that is shown. */
    onuse: () => void;
  };

  let { suggesting, source, onuse }: Props = $props();

  const uid = $props.id();
  const { items, searching } = $derived(suggesting);
  const found = $derived(items.length > 0);
  const dismiss = $derived(found ? 'Ignore' : searching ? 'Cancel' : 'Close');

  /** The longest side of the picture that all previews are cut from. */
  const SMALL = 320;
  /** Made once there is something to show. */
  const picture = $derived(found ? smallPicture(source) : '');

  function smallPicture(image: Pixels): string {
    const full = document.createElement('canvas');
    const small = document.createElement('canvas');
    try {
      paint(full, image);
      const scale = Math.min(1, SMALL / Math.max(image.width, image.height));
      small.width = Math.max(1, Math.round(image.width * scale));
      small.height = Math.max(1, Math.round(image.height * scale));
      const ctx = small.getContext('2d');
      if (!ctx) return '';
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(full, 0, 0, small.width, small.height);
      return small.toDataURL();
    } finally {
      full.width = full.height = small.width = small.height = 0;
    }
  }

  function viewBox({ box }: Item): string {
    const { x, y, w, h } = grown(box, Math.max(box.w, box.h) / 20);
    return `${x} ${y} ${w} ${h}`;
  }
</script>

{#if suggesting.open}
  <div
    class="flex items-center gap-x-3 border-b border-border bg-panel px-3 py-2"
    role="group"
    aria-label="Suggestions"
  >
    <!-- On a phone, the previews need the room. -->
    <p class={['flex items-center gap-2', found && 'max-md:sr-only']} role="status">
      {#if found}
        Found a subject
        {#if searching}<Spinner size={16} label="Looking for more" />{/if}
      {:else if searching}
        <Spinner size={16} /> Looking for the subject…
      {:else}
        No clear subject found. Choose a shape or use the brush.
      {/if}
    </p>
    {#if found}
      <div class="flex min-w-0 gap-1 overflow-x-auto p-1">
        {#each items as item, i (i)}
          <button
            type="button"
            class="ui-button h-auto! shrink-0 flex-col gap-0.5! px-1.5! py-1! text-xs aria-pressed:border-accent! aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
            aria-pressed={suggesting.shownIndex === i}
            data-suggestion
            onclick={() => suggesting.choose(i)}
            onpointerenter={(event) => {
              if (event.pointerType !== 'touch') suggesting.point(i);
            }}
            onpointerleave={() => suggesting.point(null)}
            onfocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) suggesting.choose(i);
            }}
          >
            <svg
              class="ui-checkerboard size-12 rounded-sm"
              viewBox={viewBox(item)}
              aria-hidden="true"
            >
              <clipPath id="{uid}-{i}">
                <path d={item.outline} clip-rule="evenodd" />
              </clipPath>
              <image
                href={picture}
                width={source.width}
                height={source.height}
                preserveAspectRatio="none"
                clip-path="url(#{uid}-{i})"
              />
            </svg>
            {item.label}
          </button>
        {/each}
      </div>
    {/if}
    <div class="ml-auto flex shrink-0 gap-2">
      {#if found}
        <Button variant="primary" title="Use this (Enter)" onclick={onuse}>Use this</Button>
      {/if}
      <Button title="{dismiss} (Escape)" onclick={() => suggesting.close()}>
        {dismiss}
      </Button>
    </div>
  </div>
{/if}
