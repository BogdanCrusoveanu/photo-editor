<script lang="ts">
  // Says in the top bar whether the design is saved.

  import Button from '#lib/ui/Button.svelte';
  import type { Autosave, SaveState } from './autosave.svelte.ts';

  let { autosave }: { autosave: Autosave } = $props();

  const texts: Record<SaveState, string> = {
    saved: 'Saved',
    saving: 'Saving…',
    offline: 'Offline, will retry',
    failed: 'Not saved'
  };
  const text = $derived(texts[autosave.state]);
  const failed = $derived(autosave.state === 'failed');
</script>

<!-- Only the longer text of a problem is cut off when there is no room. -->
<div
  class={[
    'flex items-center whitespace-nowrap text-muted',
    autosave.problem ? 'min-w-0' : 'shrink-0'
  ]}
>
  {#if !autosave.problem}<span>{text}</span>{/if}
  <!-- Always present, so that screen readers notice a problem, and only that. -->
  <span role="status" class={['truncate', failed && 'text-danger']}>
    {autosave.problem ? text : ''}
  </span>
  {#if failed}
    <Button class="ml-1 shrink-0 max-sm:!px-2" onclick={() => autosave.saveNow()}>Save</Button>
  {/if}
</div>
