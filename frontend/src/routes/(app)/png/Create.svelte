<script lang="ts">
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import { beforeNavigate, goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { ApiError } from '#lib/api/client.ts';
  import { cutoutAvailable } from '#lib/cutout/autoMask.ts';
  import { autoSuggest } from '#lib/cutout/autoSuggest.svelte.ts';
  import { openImage, type Opened } from '#lib/cutout/files.ts';
  import { Saving } from '#lib/cutout/saving.svelte.ts';
  import { CutoutSession } from '#lib/cutout/session.svelte.ts';
  import Workspace from '#lib/cutout/Workspace.svelte';
  import { openForEdit } from '#lib/editor/editPhoto.ts';
  import { readClipboard } from '#lib/intake/clipboard.ts';
  import { dropTarget } from '#lib/intake/drop.ts';
  import PasteButton from '#lib/intake/PasteButton.svelte';
  import { pickFiles } from '#lib/intake/pick.ts';
  import Button from '#lib/ui/Button.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import LeaveDialog from './LeaveDialog.svelte';

  /** The one of My PNGs to start with. */
  let { from }: { from: string | null } = $props();

  type Open = { session: CutoutSession; opened: Opened; saving: Saving };

  let current = $state.raw<Open | null>(null);
  let loading = $state(false);
  /** The number of the latest image asked for: an earlier one that arrives late is dropped. */
  let latest = 0;
  /** Why the PNG that was asked for did not open. */
  let problem = $state('');
  let workspace = $state<ReturnType<typeof Workspace>>();

  /** Whether the server can find a subject. If not, only the browser looks for one. */
  let available = $state(true);
  void cutoutAvailable().then((answer) => (available = answer));

  function show(session: CutoutSession, opened: Opened, savedAs?: string) {
    const report = (message: string, isSaved: boolean) =>
      toasts.show(
        message,
        isSaved ? { label: 'Open My PNGs', run: () => void goto(resolve('pngs')) } : undefined
      );
    current = { session, opened, saving: new Saving(session, { report }, savedAs) };
    problem = '';
  }

  async function openSaved(id: string) {
    const mine = ++latest;
    loading = true;
    problem = '';
    try {
      const { asset, session, opened } = await openForEdit(id);
      if (mine !== latest) return;
      show(session, opened, asset.kind === 'cutout' ? asset.name : undefined);
    } catch (error) {
      if (mine !== latest) return;
      if (error instanceof ApiError && error.code === 'NOT_FOUND') {
        problem = 'It may have been deleted.';
      } else {
        if (!(error instanceof ApiError)) console.error(error);
        problem = error instanceof Error ? error.message : 'Try again.';
      }
    }
    loading = false;
  }
  // The page is built again for another one, so once is enough.
  // svelte-ignore state_referenced_locally
  if (from) void openSaved(from);

  async function open(files: File[]) {
    const file = files[0];
    if (!file) return;
    const mine = ++latest;
    loading = true;
    try {
      const opened = await openImage(file);
      if (mine !== latest) return;
      const previous = current;
      show(new CutoutSession(opened.pixels, opened.name), opened);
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

  let asking = $state(false);
  /** Goes where the user last asked to go. */
  let leave = () => {};
  let abandoned = false;

  beforeNavigate((navigation) => {
    const { to } = navigation;
    if (abandoned || !current?.saving.dirty) return;
    // Nothing is lost on the way to the same page.
    if (!navigation.willUnload && to?.url.href === navigation.from?.url.href) return;
    // When the page is being closed, this shows the browser's warning.
    navigation.cancel();
    if (navigation.willUnload || !to) return;
    leave = () => {
      if (navigation.type === 'popstate') history.go(navigation.delta);
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- an address from the router
      else void goto(to.url);
    };
    asking = true;
  });

  async function saveAndLeave() {
    // What was done while a save was going on needs another one.
    while (current?.saving.dirty) if (!(await workspace?.save())) return;
    leave();
  }

  const pick = async () => open(await pickFiles({ multiple: false, accept: 'image/*' }));

  function onpaste(event: ClipboardEvent) {
    const { files, problem } = readClipboard(event);
    if (files.length > 0 || problem) event.preventDefault();
    if (problem) toasts.show(problem);
    open(files);
  }
</script>

<svelte:window {onpaste} />

<!-- As high as the window without the bar above, so that only the parts inside scroll. -->
<main class="flex h-[calc(100dvh-var(--header-h))] flex-col" {@attach dropTarget(open)}>
  <h1 class="sr-only">PNG creator</h1>
  {#if current}
    <!-- A new one for another image, so that nothing of the last one's tools stays. -->
    {#key current}
      <Workspace bind:this={workspace} {...current} onfiles={open} onopen={pick} />
    {/key}
  {:else if from && !problem}
    <div class="m-auto p-6"><Spinner label="Opening the PNG" /></div>
  {:else if from}
    <div class="m-auto p-6">
      <EmptyState title="The PNG could not be opened" text={problem}>
        <div class="flex flex-wrap justify-center gap-2">
          <Button variant="primary" onclick={() => openSaved(from)}>Try again</Button>
          <a class="ui-button" href={resolve('pngs')}>Back to My PNGs</a>
        </div>
      </EmptyState>
    </div>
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
      <div class="mt-3 flex flex-col items-center text-center text-sm text-muted">
        <p>
          {#if !available}
            The subject is looked for in your browser. Nothing is sent.
          {:else if autoSuggest.on}
            A small copy is sent to this server to find the subject. It is not stored.
          {:else}
            Nothing is sent to find the subject until you ask for suggestions.
          {/if}
        </p>
        <label class="flex min-h-(--control-h) cursor-pointer items-center gap-2">
          <input type="checkbox" role="switch" bind:checked={autoSuggest.on} />
          Suggest automatically
        </label>
      </div>
    </div>
  {/if}
</main>

<LeaveDialog
  bind:open={asking}
  onsave={saveAndLeave}
  onleave={() => {
    abandoned = true;
    leave();
  }}
/>
