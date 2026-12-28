<script lang="ts">
  // Collage layouts, and the space and corners of the cells.

  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import {
    cellItems,
    cellRadius,
    chooseLayout,
    LAYOUTS,
    setCollageRadius,
    setSpacing,
    type Layout,
    type Spacing
  } from '#lib/doc/collage.ts';
  import { canEdit } from '#lib/doc/ops.ts';
  import Button from '#lib/ui/Button.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { commands, type Shell } from '../commands.ts';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';

  let { shell }: { shell: Shell } = $props();

  const store = getEditor();

  const doc = $derived(store.doc);
  const collage = $derived(doc.collage);
  const cells = $derived(cellItems(doc));
  const radius = $derived(cellRadius(doc));

  /** A tenth of the shorter side, and at least 100 px. A larger value that is there fits too. */
  const reach = $derived(Math.max(100, Math.round(Math.min(doc.width, doc.height) / 10)));

  const counts = [...new Set(LAYOUTS.map((layout) => layout.cells.length))];
  const label = ({ name, cells }: Layout) => `${cells.length} photos: ${name}`;

  /** A slider for the gap or the padding, with its longest value. */
  function spacing(key: keyof Spacing, label: string) {
    const events = sliding(store, label, (doc, value) => setSpacing(doc, { [key]: value }));
    // Stays as it is during a slide: the track must not get shorter under the pointer.
    let held = $state<number | null>(null);
    const max = () => held ?? Math.max(reach, store.doc.collage?.[key] ?? 0);
    return {
      get max() {
        return max();
      },
      onpreview(value: number) {
        held = max();
        events.onpreview(value);
      },
      oncommit(value: number) {
        held = null;
        events.oncommit(value);
      },
      oncancel() {
        held = null;
        events.oncancel();
      }
    };
  }
  const gap = spacing('gap', 'Change gap');
  const padding = spacing('padding', 'Change padding');
  const corners = sliding(store, 'Change corners', (doc, percent) =>
    setCollageRadius(doc, percent / 100)
  );

  const pixels = (value: number) => `${Math.round(value)} px`;
</script>

<div class="flex flex-col gap-4">
  {#if collage}
    <div class="flex flex-col gap-2">
      <Slider label="Gap" value={collage.gap} format={pixels} {...gap} />
      <Slider label="Padding" value={collage.padding} format={pixels} {...padding} />
      <Slider
        label="Rounded corners"
        value={Math.round((radius || 0) * 100)}
        mixed={Number.isNaN(radius)}
        defaultValue={0}
        format={(value) => (Number.isNaN(radius) ? 'Mixed' : `${value}%`)}
        disabled={!cells.some(canEdit)}
        {...corners}
      />
      <Button onclick={() => commands.addPhotos.run(store, shell)}>
        <ImagePlus size={16} aria-hidden="true" />{commands.addPhotos.label}
      </Button>
      <p class="text-muted">Drag a photo to another cell to swap them.</p>
    </div>
  {/if}

  {#each counts as count (count)}
    <div role="group" aria-label="{count} photos">
      <h3 class="ui-label mb-1">{count} photos</h3>
      <div class="flex flex-wrap gap-1">
        {#each LAYOUTS.filter((layout) => layout.cells.length === count) as layout (layout.id)}
          <button
            type="button"
            class="rounded-control border border-border p-1 text-muted hover:bg-bg aria-pressed:border-accent aria-pressed:text-accent"
            aria-label={label(layout)}
            title={label(layout)}
            aria-pressed={collage?.layoutId === layout.id}
            onclick={() => store.commit('Choose layout', (doc) => chooseLayout(doc, layout.id))}
          >
            <svg class="size-12" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
              {#each layout.cells as cell (cell.id)}
                <rect
                  x={cell.x * 100 + 2}
                  y={cell.y * 100 + 2}
                  width={cell.w * 100 - 4}
                  height={cell.h * 100 - 4}
                  rx="2"
                />
              {/each}
            </svg>
          </button>
        {/each}
      </div>
    </div>
  {/each}
</div>
