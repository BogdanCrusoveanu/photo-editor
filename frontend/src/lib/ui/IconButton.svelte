<script lang="ts">
  import { mergeProps } from 'bits-ui';
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import Tooltip from './Tooltip.svelte';

  type Props = HTMLButtonAttributes & {
    /** Read by screen readers and shown in the tooltip. */
    label: string;
    shortcut?: string;
    /** Set for a toggle button. */
    pressed?: boolean;
    children: Snippet;
  };

  let { label, shortcut, pressed, type = 'button', children, ...rest }: Props = $props();
</script>

<Tooltip text={label} {shortcut}>
  {#snippet trigger(props)}
    <button
      {...mergeProps(props, rest)}
      {type}
      disabled={rest.disabled}
      class={['ui-button ui-button-ghost ui-icon-button', rest.class]}
      aria-label={label}
      aria-pressed={pressed}
    >
      {@render children()}
    </button>
  {/snippet}
</Tooltip>
