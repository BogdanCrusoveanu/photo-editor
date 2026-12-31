<script lang="ts">
  // The name of a photo or PNG while it is changed, in the place where it is shown.

  import { untrack } from 'svelte';
  import { failure } from '#lib/dashboard/designs.svelte.ts';

  type Props = {
    name: string;
    label: string;
    onrename: (name: string) => Promise<void>;
    /** `refocus` is false when the focus has already gone somewhere else. */
    onclose: (refocus: boolean) => void;
  };

  let { name, label, onrename, onclose }: Props = $props();

  const id = $props.id();
  let next = $state(untrack(() => name));
  let error = $state('');
  let saving = false;
  let closed = false;
  let input = $state<HTMLInputElement>();

  export function focus() {
    input?.select();
    input?.focus();
  }

  function close(refocus: boolean) {
    if (closed) return;
    closed = true;
    onclose(refocus);
  }

  async function save(refocus: boolean) {
    if (closed || saving) return;
    const wanted = next.trim();
    // Leaving the field with nothing to save gives the rename up.
    if (wanted === name || (!wanted && !refocus)) return close(refocus);
    if (!wanted) {
      error = 'Enter a name.';
      return;
    }
    saving = true;
    error = '';
    try {
      await onrename(wanted);
      close(refocus && document.activeElement === input);
    } catch (cause) {
      error = failure(cause);
    } finally {
      saving = false;
    }
  }

  function keydown(event: KeyboardEvent) {
    // Enter and Escape can belong to an input method that is composing a character.
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      save(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  }
</script>

<input
  bind:this={input}
  class="ui-input"
  aria-label={label}
  aria-invalid={error ? true : undefined}
  aria-describedby={error ? id : undefined}
  maxlength="120"
  autocomplete="off"
  spellcheck="false"
  bind:value={next}
  onkeydown={keydown}
  onblur={() => save(false)}
/>
{#if error}<p {id} class="text-xs text-danger" role="alert">{error}</p>{/if}
