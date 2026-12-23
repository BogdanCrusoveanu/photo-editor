<script lang="ts">
  // Every keyboard shortcut that works, from the table in `shortcuts.ts`.

  import Dialog from '#lib/ui/Dialog.svelte';
  import { searchShortcuts } from './shortcuts.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  let query = $state('');
  let input = $state<HTMLInputElement>();
  const groups = $derived(searchShortcuts(query));

  function start(event: Event) {
    event.preventDefault();
    query = '';
    input?.focus();
  }
</script>

<Dialog bind:open title="Keyboard shortcuts" onopenautofocus={start}>
  <input
    bind:this={input}
    bind:value={query}
    class="ui-input"
    type="search"
    placeholder="Search"
    aria-label="Search shortcuts"
  />
  <!-- One height, so that the dialog does not jump while searching. -->
  <div class="mt-3 h-[min(26rem,60dvh)] overflow-y-auto">
    {#each groups as { name, rows } (name)}
      <section class="mb-4">
        <h3 class="mb-1 text-xs text-muted">{name}</h3>
        <ul>
          {#each rows as { label, keys } (label)}
            <li class="flex min-h-8 items-center justify-between gap-3">
              {label}
              <span class="flex shrink-0 gap-1">
                {#each keys as each (each)}
                  <kbd
                    class="min-w-6 rounded-control border border-border bg-bg px-1.5 py-0.5 text-center text-xs"
                  >
                    {each}
                  </kbd>
                {/each}
              </span>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
    <p role="status" class="text-muted">
      {groups.length === 0 ? 'No shortcut found. Try another word.' : ''}
    </p>
  </div>
</Dialog>
