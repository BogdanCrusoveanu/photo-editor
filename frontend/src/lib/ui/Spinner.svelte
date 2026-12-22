<script lang="ts">
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';

  let { size = 24, label = 'Loading' }: { size?: number; label?: string } = $props();
</script>

<span class="inline-flex" role="status" aria-label={label}>
  <LoaderCircle {size} class="animate-spin" aria-hidden="true" />
</span>
