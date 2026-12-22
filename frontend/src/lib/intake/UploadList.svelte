<script lang="ts">
  import RotateCw from '@lucide/svelte/icons/rotate-cw';
  import X from '@lucide/svelte/icons/x';
  import IconButton from '#lib/ui/IconButton.svelte';
  import type { UploadItem, UploadQueue } from './upload.svelte.ts';

  let { queue }: { queue: UploadQueue } = $props();

  const busy = (item: UploadItem) => item.state === 'waiting' || item.state === 'uploading';

  function status(item: UploadItem): string {
    if (item.state === 'waiting') return 'Waiting';
    if (item.state === 'uploading') return `${Math.round(item.progress * 100)}%`;
    if (item.state === 'done') return 'Photo added';
    if (item.state === 'cancelled') return 'Cancelled';
    return item.error ?? '';
  }
</script>

{#if queue.items.length > 0}
  <ul class="flex flex-col gap-2" aria-label="Uploads">
    {#each queue.items as item (item.id)}
      <li class="flex items-center gap-2">
        <div class="min-w-0 flex-1">
          <div class="truncate">{item.file.name}</div>
          {#if item.state === 'uploading'}
            <progress
              class="w-full accent-accent"
              value={item.progress}
              aria-label={item.file.name}
            >
            </progress>
          {/if}
          <div
            class={['text-xs tabular-nums', item.state === 'failed' ? 'text-danger' : 'text-muted']}
            role={item.state === 'failed' ? 'alert' : undefined}
          >
            {status(item)}
          </div>
        </div>
        {#if item.retryable && (item.state === 'failed' || item.state === 'cancelled')}
          <IconButton label="Try again" onclick={() => queue.retry(item.id)}>
            <RotateCw size={16} />
          </IconButton>
        {/if}
        <IconButton
          label={busy(item) ? 'Cancel upload' : 'Remove from list'}
          onclick={() => (busy(item) ? queue.cancel(item.id) : queue.dismiss(item.id))}
        >
          <X size={16} />
        </IconButton>
      </li>
    {/each}
  </ul>
{/if}
