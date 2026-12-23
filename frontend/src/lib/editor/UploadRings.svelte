<script lang="ts">
  // How far the upload of each new photo is, as a ring in its middle. Pressing it gives the photo up.

  import X from '@lucide/svelte/icons/x';
  import type { Arriving, PhotoAdder } from './addPhotos.svelte.ts';
  import { getEditor } from './store.svelte.ts';

  let { photos, arriving }: { photos: PhotoAdder; arriving: Arriving[] } = $props();

  const store = getEditor();
</script>

<div class="pointer-events-none absolute inset-0 overflow-hidden">
  {#each arriving as { id, name, x, y } (id)}
    {const progress = $derived(photos.progressOf(id))}
    {#if progress !== null}
      <div
        class="absolute size-11 -translate-1/2"
        style:left="{store.view.x + x * store.view.zoom}px"
        style:top="{store.view.y + y * store.view.zoom}px"
      >
        <progress class="sr-only" value={progress} aria-label="Adding {name}"></progress>
        <button
          type="button"
          class="pointer-events-auto flex size-full items-center justify-center rounded-full bg-panel shadow-(--shadow-popup)"
          aria-label="Stop adding {name}"
          title="Stop adding {name}"
          onclick={() => photos.cancel(id)}
        >
          <svg class="absolute inset-0 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
            <g fill="none" stroke-width="3">
              <circle cx="22" cy="22" r="19" stroke="var(--border)" />
              <circle
                cx="22"
                cy="22"
                r="19"
                stroke="var(--accent)"
                pathLength="1"
                stroke-dasharray="{progress} 1"
              />
            </g>
          </svg>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    {/if}
  {/each}
</div>
