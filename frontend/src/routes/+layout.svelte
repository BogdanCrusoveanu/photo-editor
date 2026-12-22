<script lang="ts">
  import type { Snippet } from 'svelte';
  import '#lib/ui/theme.svelte.ts';
  import Toaster from '#lib/ui/Toaster.svelte';
  import '../app.css';

  let { children }: { children: Snippet } = $props();
</script>

{@render children()}
<Toaster />
