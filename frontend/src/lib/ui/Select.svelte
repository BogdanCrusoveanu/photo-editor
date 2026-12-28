<script lang="ts" generics="T extends string">
  import Check from '@lucide/svelte/icons/check';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import { Select } from 'bits-ui';

  type Props = {
    label: string;
    value: T;
    items: { value: T; label: string; disabled?: boolean }[];
    disabled?: boolean;
    /** Shown while the value is none of the items. */
    placeholder?: string;
    onchange?: (value: T) => void;
  };

  let {
    label,
    value = $bindable(),
    items,
    disabled = false,
    placeholder = '',
    onchange
  }: Props = $props();

  const selected = $derived(items.find((item) => item.value === value)?.label ?? placeholder);
</script>

<div class="flex flex-col items-start gap-1">
  <span class="ui-label" aria-hidden="true">{label}</span>
  <Select.Root
    type="single"
    {items}
    {disabled}
    bind:value={
      () => value as string,
      (next) => {
        value = next as T;
        onchange?.(next as T);
      }
    }
  >
    <Select.Trigger class="ui-button min-w-40 !justify-between" aria-label="{label}: {selected}">
      {selected}
      <ChevronDown size={16} />
    </Select.Trigger>
    <Select.Portal>
      <Select.Content sideOffset={4} class="ui-popup min-w-(--bits-select-anchor-width)">
        <Select.Viewport class="max-h-72">
          {#each items as item (item.value)}
            <Select.Item
              class="ui-option justify-between"
              value={item.value}
              label={item.label}
              disabled={item.disabled}
            >
              {#snippet children({ selected })}
                {item.label}
                {#if selected}<Check size={16} />{/if}
              {/snippet}
            </Select.Item>
          {/each}
        </Select.Viewport>
      </Select.Content>
    </Select.Portal>
  </Select.Root>
</div>
