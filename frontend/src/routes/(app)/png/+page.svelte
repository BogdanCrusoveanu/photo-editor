<script lang="ts">
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import { APP_NAME } from '#lib/app.ts';
  import { openImage, type Opened } from '#lib/cutout/files.ts';
  import { CutoutSession } from '#lib/cutout/session.svelte.ts';
  import Workspace from '#lib/cutout/Workspace.svelte';
  import { readClipboard } from '#lib/intake/clipboard.ts';
  import { dropTarget } from '#lib/intake/drop.ts';
  import PasteButton from '#lib/intake/PasteButton.svelte';
  import { pickFiles } from '#lib/intake/pick.ts';
  import Button from '#lib/ui/Button.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';

  type Open = { session: CutoutSession; opened: Opened };

  let current = $state.raw<Open | null>(null);
  let loading = $state(false);
  /** The number of the latest image asked for: an earlier one that arrives late is dropped. */
  let latest = 0;

  async function open(files: File[]) {
    const file = files[0];
    if (!file) return;
    const mine = ++latest;
    loading = true;
    try {
      const opened = await openImage(file);
      if (mine !== latest) return;
      const previous = current;
      current = { session: new CutoutSession(opened.pixels, opened.name), opened };
      if (previous) {
        toasts.show('Image replaced', { label: 'Undo', run: () => (current = previous) });
      }
    } catch (error) {
      console.error(error);
      if (mine !== latest) return;
      toasts.show(error instanceof Error ? error.message : 'The image could not be opened.');
    }
    loading = false;
  }

  const pick = async () => open(await pickFiles({ multiple: false, accept: 'image/*' }));

  function onpaste(event: ClipboardEvent) {
    const { files, problem } = readClipboard(event);
    if (files.length > 0 || problem) event.preventDefault();
    if (problem) toasts.show(problem);
    open(files);
  }
</script>

<svelte:head>
  <title>PNG creator · {APP_NAME}</title>
</svelte:head>

<svelte:window {onpaste} />

<!-- As high as the window without the bar above, so that only the parts inside scroll. -->
<main class="flex h-[calc(100dvh-var(--header-h))] flex-col" {@attach dropTarget(open)}>
  <h1 class="sr-only">PNG creator</h1>
  {#if current}
    <!-- A new one for another image, so that nothing of the last one's tools stays. -->
    {#key current}
      <Workspace {...current} onfiles={open} onopen={pick} />
    {/key}
  {:else}
    <div class="m-auto flex w-full max-w-xl flex-col p-6">
      <div
        class="flex flex-col items-center gap-4 rounded-panel border-2 border-dashed border-border-strong bg-panel px-6 py-16 text-center"
      >
        <ImagePlus size={40} class="text-muted" aria-hidden="true" />
        <p class="text-xl font-semibold">Paste an image (Ctrl+V)</p>
        <p class="text-muted">
          Or drop one here. Then crop it, give it a shape and a size, and download a PNG.
        </p>
        <div class="flex flex-wrap justify-center gap-2">
          <Button variant="primary" onclick={pick}>Choose a file</Button>
          <PasteButton onfiles={open} />
        </div>
        {#if loading}
          <p class="flex items-center gap-2" role="status"><Spinner size={16} /> Opening…</p>
        {/if}
      </div>
    </div>
  {/if}
</main>
