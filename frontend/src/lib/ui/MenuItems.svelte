<script lang="ts" module>
  import type { Component } from 'svelte';

  export type MenuItem =
    | 'separator'
    | {
        label: string;
        icon?: Component<{ size?: number }>;
        shortcut?: string;
        disabled?: boolean;
        danger?: boolean;
        onselect: () => void;
      };
</script>

<script lang="ts">
  // The rows of a menu, whatever opens it.

  import { DropdownMenu } from 'bits-ui';

  let { items }: { items: MenuItem[] } = $props();
</script>

{#each items as item, index (index)}
  {#if item === 'separator'}
    <DropdownMenu.Separator class="my-1 h-px bg-border" />
  {:else}
    <DropdownMenu.Item
      class={['ui-option', item.danger && 'text-danger']}
      disabled={item.disabled}
      onSelect={item.onselect}
    >
      {#if item.icon}<item.icon size={16} />{/if}
      {item.label}
      {#if item.shortcut}<kbd class="ml-auto text-xs text-muted">{item.shortcut}</kbd>{/if}
    </DropdownMenu.Item>
  {/if}
{/each}
