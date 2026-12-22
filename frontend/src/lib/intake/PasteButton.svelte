<script lang="ts">
  import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
  import Button from '#lib/ui/Button.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { canReadClipboard, readClipboardItems } from './clipboard.ts';

  let { onfiles }: { onfiles: (files: File[]) => void } = $props();

  let reading = $state(false);

  async function paste() {
    reading = true;
    const { files, problem } = await readClipboardItems();
    reading = false;
    if (problem) toasts.show(problem);
    if (files.length > 0) onfiles(files);
  }
</script>

{#if canReadClipboard()}
  <Button onclick={paste} loading={reading}>
    <ClipboardPaste size={16} aria-hidden="true" />
    Paste
  </Button>
{/if}
