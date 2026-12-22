<script lang="ts" generics="T extends string">
  import { Tabs } from 'bits-ui';
  import type { Snippet } from 'svelte';

  type Props = {
    /** Names the group of tabs for screen readers. */
    label: string;
    value: T;
    tabs: { value: T; label: string; disabled?: boolean }[];
    panel: Snippet<[T]>;
  };

  let { label, value = $bindable(), tabs, panel }: Props = $props();
</script>

<Tabs.Root bind:value={() => value as string, (next) => (value = next as T)}>
  <Tabs.List class="flex gap-1 border-b border-border" aria-label={label}>
    {#each tabs as tab (tab.value)}
      <Tabs.Trigger
        class="min-h-(--control-h) cursor-pointer border-b-2 border-transparent px-3 text-muted disabled:cursor-default disabled:opacity-50 data-[state=active]:border-accent data-[state=active]:text-text"
        value={tab.value}
        disabled={tab.disabled}
      >
        {tab.label}
      </Tabs.Trigger>
    {/each}
  </Tabs.List>
  {#each tabs as tab (tab.value)}
    <Tabs.Content class="py-3" value={tab.value}>
      {@render panel(tab.value)}
    </Tabs.Content>
  {/each}
</Tabs.Root>
