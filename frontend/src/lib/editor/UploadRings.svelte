<script lang="ts">
  // How far the upload of each new photo is, as a ring in its middle. Pressing it gives the photo up.

  import type { Arriving, PhotoAdder } from './addPhotos.svelte.ts';
  import ProgressRing from './ProgressRing.svelte';

  let { photos, arriving }: { photos: PhotoAdder; arriving: Arriving[] } = $props();
</script>

<div class="pointer-events-none absolute inset-0 overflow-hidden">
  {#each arriving as { id, name, x, y } (id)}
    {const progress = $derived(photos.progressOf(id))}
    {#if progress !== null}
      <ProgressRing
        {x}
        {y}
        {progress}
        label="Adding {name}"
        stopLabel="Stop adding {name}"
        onstop={() => photos.cancel(id)}
      />
    {/if}
  {/each}
</div>
