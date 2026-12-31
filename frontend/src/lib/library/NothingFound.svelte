<script lang="ts">
  // The answer to a search that found nothing.

  import Button from '#lib/ui/Button.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import type { PhotoLibrary } from './photos.svelte.ts';

  let { library, oncleared }: { library: PhotoLibrary; oncleared: () => void } = $props();

  const NAMES = { upload: 'photo', cutout: 'PNG', all: 'photo or PNG' };
</script>

<div role="status">
  <EmptyState title="No {NAMES[library.shown.kind ?? 'all']} named “{library.shown.q}”">
    <Button
      onclick={() => {
        library.searchNow('');
        oncleared();
      }}
    >
      Clear search
    </Button>
  </EmptyState>
</div>
