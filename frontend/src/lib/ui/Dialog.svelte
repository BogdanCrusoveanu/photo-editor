<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  type Props = {
    open: boolean;
    title: string;
    description?: string;
    children?: Snippet;
    actions?: Snippet;
    /** Call `preventDefault` on the event to focus something else than the first button. */
    onopenautofocus?: (event: Event) => void;
  };

  let {
    open = $bindable(),
    title,
    description,
    children,
    actions,
    onopenautofocus
  }: Props = $props();
</script>

<Dialog.Root bind:open>
  <Dialog.Portal>
    <Dialog.Overlay class="ui-overlay" />
    <Dialog.Content class="ui-dialog" onOpenAutoFocus={onopenautofocus}>
      <div class="flex items-start justify-between gap-3">
        <Dialog.Title class="text-xl font-semibold">{title}</Dialog.Title>
        <Dialog.Close class="ui-button ui-button-ghost ui-icon-button" aria-label="Close">
          <X size={16} />
        </Dialog.Close>
      </div>
      {#if description}
        <Dialog.Description class="mt-2 text-muted">{description}</Dialog.Description>
      {/if}
      {#if children}<div class="mt-4">{@render children()}</div>{/if}
      {#if actions}<div class="mt-5 flex justify-end gap-2">{@render actions()}</div>{/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>
