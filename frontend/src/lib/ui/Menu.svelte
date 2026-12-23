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
  import { DropdownMenu } from 'bits-ui';
  import type { Snippet } from 'svelte';

  type Props = {
    label: string;
    /** Names the button when its text does not say enough. */
    name?: string;
    class?: string;
    items: MenuItem[];
    /** Shown instead of the label, which then only names the button. */
    icon?: Snippet;
    disabled?: boolean;
    /** Call `preventDefault` on the event to move the focus elsewhere than to the button. */
    oncloseautofocus?: (event: Event) => void;
  };

  let {
    label,
    name = label,
    class: style,
    items,
    icon,
    disabled = false,
    oncloseautofocus
  }: Props = $props();
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    class={['ui-button', icon && 'ui-button-ghost ui-icon-button', style]}
    aria-label={name}
    {disabled}
  >
    {#if icon}{@render icon()}{:else}{label}{/if}
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content
      sideOffset={4}
      class="ui-popup min-w-48"
      onCloseAutoFocus={oncloseautofocus}
    >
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
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
