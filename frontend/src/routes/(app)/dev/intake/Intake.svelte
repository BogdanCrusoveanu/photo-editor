<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { Asset } from '#lib/api/generated/Asset.ts';
  import { readClipboard } from '#lib/intake/clipboard.ts';
  import { dropTarget } from '#lib/intake/drop.ts';
  import PasteButton from '#lib/intake/PasteButton.svelte';
  import { pickFiles } from '#lib/intake/pick.ts';
  import { UploadQueue } from '#lib/intake/upload.svelte.ts';
  import UploadList from '#lib/intake/UploadList.svelte';
  import Button from '#lib/ui/Button.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';

  let added = $state.raw<Asset[]>([]);
  const queue = new UploadQueue(({ asset }) => {
    if (asset) added = [...added, asset];
  });
  onDestroy(() => queue.cancelAll());

  const add = (files: File[]) => queue.uploadPhotos(files);

  function onpaste(event: ClipboardEvent) {
    const { files, problem } = readClipboard(event);
    if (files.length > 0 || problem) event.preventDefault();
    if (problem) toasts.show(problem);
    add(files);
  }
</script>

<svelte:window {onpaste} />

<main class="mx-auto flex min-h-[80vh] max-w-xl flex-col gap-4 p-8" {@attach dropTarget(add)}>
  <h1 class="text-xl font-semibold">Photo intake</h1>
  <p class="text-muted">Paste or drop photos here, or use a button.</p>
  <div class="flex gap-2">
    <Button variant="primary" onclick={async () => add(await pickFiles())}>Choose photos</Button>
    <PasteButton onfiles={add} />
  </div>
  <UploadList {queue} />
  <ul aria-label="Added photos">
    {#each added as asset, index (index)}
      <li>{asset.name} · {asset.width} × {asset.height}</li>
    {/each}
  </ul>
</main>
