<script lang="ts">
  // How far the removal of each background is, as a ring in the middle of its photo.

  import type { PhotoCutouts } from './cutout.svelte.ts';
  import ProgressRing from './ProgressRing.svelte';

  let { cutouts }: { cutouts: PhotoCutouts } = $props();
</script>

<div class="pointer-events-none absolute inset-0 overflow-hidden">
  {#each cutouts.working as { itemId, name, x, y } (itemId)}
    <ProgressRing
      {x}
      {y}
      progress={cutouts.progressOf(itemId)}
      label="Removing the background of {name}"
      stopLabel="Stop removing the background of {name}"
      onstop={() => cutouts.cancel(itemId)}
    />
  {/each}
</div>
