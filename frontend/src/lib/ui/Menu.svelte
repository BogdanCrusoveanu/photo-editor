<script lang="ts" module>
  export type { MenuItem } from './MenuItems.svelte';
</script>

<script lang="ts">
  import { DropdownMenu } from 'bits-ui';
  import type { Snippet } from 'svelte';
  import MenuItems, { type MenuItem } from './MenuItems.svelte';

  type Props = {
    label: string;
    /** Names the button when its text does not say enough. */
    name?: string;
    class?: string;
    items: MenuItem[];
    /** Shown instead of the label, which then only names the button. */
    icon?: Snippet;
    disabled?: boolean;
    onopen?: () => void;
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
    onopen,
    oncloseautofocus
  }: Props = $props();
</script>

<DropdownMenu.Root onOpenChange={(open) => open && onopen?.()}>
  <DropdownMenu.Trigger
    class={['ui-button', icon && 'ui-button-ghost ui-icon-button', style]}
    aria-label={name}
    {disabled}
  >
    {#if icon}{@render icon()}{:else}<span class="truncate">{label}</span>{/if}
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content
      sideOffset={4}
      class="ui-popup min-w-48 outline-none"
      onCloseAutoFocus={oncloseautofocus}
    >
      <MenuItems {items} />
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>
