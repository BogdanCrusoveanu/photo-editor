<script lang="ts">
  import X from '@lucide/svelte/icons/x';

  type Props = {
    message: string;
    action?: { label: string; run: () => void };
    ondismiss: () => void;
  };

  let { message, action, ondismiss }: Props = $props();

  let hovered = $state(false);
  let focused = $state(false);

  // The 5 seconds start again after the pointer or focus leaves.
  $effect(() => {
    if (hovered || focused) return;
    const timer = setTimeout(() => ondismiss(), 5000);
    return () => clearTimeout(timer);
  });
</script>

<!-- The handlers only pause the timer. -->
<div
  class="ui-popup pointer-events-auto flex items-center gap-2 !pl-3"
  role="group"
  aria-label={message}
  onpointerenter={() => (hovered = true)}
  onpointerleave={() => (hovered = false)}
  onfocusin={() => (focused = true)}
  onfocusout={(event) => {
    focused = event.currentTarget.contains(event.relatedTarget as Node | null);
  }}
>
  <span class="mr-auto">{message}</span>
  {#if action}
    <button
      type="button"
      class="ui-button ui-button-ghost font-semibold text-accent"
      onclick={() => {
        action.run();
        ondismiss();
      }}
    >
      {action.label}
    </button>
  {/if}
  <button
    type="button"
    class="ui-button ui-button-ghost ui-icon-button"
    aria-label="Dismiss"
    onclick={ondismiss}
  >
    <X size={16} />
  </button>
</div>
