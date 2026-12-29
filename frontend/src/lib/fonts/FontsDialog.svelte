<script lang="ts">
  // The user's own font families, with a sample of each, and deleting them.

  import Trash from '@lucide/svelte/icons/trash-2';
  import { untrack } from 'svelte';
  import { ApiError } from '#lib/api/client.ts';
  import Button from '#lib/ui/Button.svelte';
  import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
  import Dialog from '#lib/ui/Dialog.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { addFonts, chooseFonts, FONT_RULE } from './add.ts';
  import { ownFonts } from './own.svelte.ts';
  import { sampleWhenSeen } from './sampleWhenSeen.ts';

  let { open = $bindable() }: { open: boolean } = $props();

  const SAMPLE = 'The quick brown fox: ăâîșț 0123';

  let doomed = $state('');
  let confirming = $state(false);

  $effect(() => {
    if (open) untrack(() => void ownFonts.refresh());
  });

  async function remove(family: string) {
    try {
      await ownFonts.remove(family);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      toasts.show(error.message);
    }
  }
</script>

<Dialog bind:open title="Manage fonts" description={FONT_RULE}>
  {#if ownFonts.fonts.length === 0}
    <p class="text-muted">
      {ownFonts.listed ? 'You have not added any fonts.' : 'Your fonts could not be loaded yet.'}
    </p>
  {:else}
    <ul class="flex max-h-80 flex-col gap-2 overflow-y-auto">
      {#each ownFonts.fonts as font (font.family)}
        <li class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="truncate font-semibold">{font.family}</p>
            <p class="truncate text-xl" {@attach sampleWhenSeen(font, 20, SAMPLE)}>
              {SAMPLE}
            </p>
          </div>
          <IconButton
            label="Delete {font.family}"
            onclick={() => {
              doomed = font.family;
              confirming = true;
            }}
          >
            <Trash size={16} />
          </IconButton>
        </li>
      {/each}
    </ul>
  {/if}
  {#snippet actions()}
    <Button variant="primary" onclick={async () => addFonts(await chooseFonts())}>Add font</Button>
  {/snippet}
</Dialog>

<ConfirmDialog
  bind:open={confirming}
  title="Delete {doomed}?"
  message="Designs that use this font will show Inter instead. Adding it again repairs them."
  confirmLabel="Delete font"
  onconfirm={() => remove(doomed)}
/>
