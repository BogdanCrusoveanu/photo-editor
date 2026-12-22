<script lang="ts">
  import Eye from '@lucide/svelte/icons/eye';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import type { HTMLInputAttributes } from 'svelte/elements';

  type Props = HTMLInputAttributes & {
    label: string;
    value: string;
    /** Shown under the field, and read with it. */
    error?: string;
    hint?: string;
  };

  let { label, value = $bindable(), error, hint, type = 'text', ...rest }: Props = $props();

  const id = $props.id();
  let shown = $state(false);
  const password = $derived(type === 'password');
  const note = $derived(error ?? hint);
</script>

<div class="flex flex-col gap-1">
  <label class="ui-label" for={id}>{label}</label>
  <div class="flex gap-1">
    <input
      {...rest}
      {id}
      class="ui-input"
      type={password && shown ? 'text' : type}
      aria-invalid={error ? true : undefined}
      aria-describedby={note ? `${id}-note` : undefined}
      bind:value
    />
    {#if password}
      <button
        type="button"
        class="ui-button ui-icon-button shrink-0"
        aria-label="Show password"
        aria-pressed={shown}
        onclick={() => (shown = !shown)}
      >
        {#if shown}<EyeOff size={16} />{:else}<Eye size={16} />{/if}
      </button>
    {/if}
  </div>
  {#if note}
    <p id="{id}-note" class={['text-xs', error ? 'text-danger' : 'text-muted']}>{note}</p>
  {/if}
</div>
