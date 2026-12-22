<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import Spinner from './Spinner.svelte';

  type Props = HTMLButtonAttributes & {
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
    loading?: boolean;
    children: Snippet;
  };

  let {
    variant = 'secondary',
    loading = false,
    disabled = false,
    type = 'button',
    children,
    ...rest
  }: Props = $props();
</script>

<button
  {...rest}
  {type}
  class={['ui-button', `ui-button-${variant}`, rest.class]}
  disabled={disabled || loading}
  aria-busy={loading}
>
  {#if loading}<Spinner size={16} />{/if}
  {@render children()}
</button>
