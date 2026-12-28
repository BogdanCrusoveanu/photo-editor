<script lang="ts" module>
  import type { Component } from 'svelte';

  /** A few choices of which one is on. */
  export type MenuChoices = {
    /** Read by screen readers: what is chosen. */
    name: string;
    /** `null` if none of them is on. */
    value: string | null;
    choices: readonly { value: string; label: string; hint?: string }[];
    onchoose: (value: string) => void;
  };

  export type MenuItem =
    | 'separator'
    | MenuChoices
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

  import Check from '@lucide/svelte/icons/check';
  import { DropdownMenu } from 'bits-ui';

  let { items }: { items: MenuItem[] } = $props();
</script>

{#each items as item, index (index)}
  {#if item === 'separator'}
    <DropdownMenu.Separator class="my-1 h-px bg-border" />
  {:else if 'choices' in item}
    <DropdownMenu.RadioGroup value={item.value ?? ''} aria-label={item.name}>
      {#each item.choices as { value, label, hint } (value)}
        <DropdownMenu.RadioItem
          class="ui-option justify-between"
          {value}
          onSelect={() => item.onchoose(value)}
        >
          {#snippet children({ checked })}
            <span class="flex flex-col py-1">
              {label}
              {#if hint}<span class="text-xs text-muted">{hint}</span>{/if}
            </span>
            {#if checked}<Check class="shrink-0" size={16} />{/if}
          {/snippet}
        </DropdownMenu.RadioItem>
      {/each}
    </DropdownMenu.RadioGroup>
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
