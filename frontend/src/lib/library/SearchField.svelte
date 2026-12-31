<script lang="ts">
  import Search from '@lucide/svelte/icons/search';
  import type { PhotoLibrary } from './photos.svelte.ts';

  let { library, label }: { library: PhotoLibrary; label: string } = $props();

  let input = $state<HTMLInputElement>();

  export function focus() {
    input?.focus();
  }
</script>

<div class="relative">
  <Search
    size={16}
    class="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted"
    aria-hidden="true"
  />
  <input
    bind:this={input}
    class="ui-input !pl-8"
    type="search"
    aria-label={label}
    placeholder={label}
    maxlength="120"
    autocomplete="off"
    spellcheck="false"
    value={library.q}
    oninput={(event) => library.search(event.currentTarget.value)}
  />
</div>
