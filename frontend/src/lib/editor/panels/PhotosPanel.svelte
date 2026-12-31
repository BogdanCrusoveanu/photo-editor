<script lang="ts">
  // The uploaded photos. A click adds one to the design, and so does dragging it there.

  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import SquareDashed from '@lucide/svelte/icons/square-dashed';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { onMount, tick } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import { ApiError } from '#lib/api/client.ts';
  import type { Asset } from '#lib/api/generated/Asset.ts';
  import { failure } from '#lib/dashboard/designs.svelte.ts';
  import { withoutPhoto } from '#lib/doc/photos.ts';
  import PasteButton from '#lib/intake/PasteButton.svelte';
  import { thumbnailUrl, type PhotoLibrary } from '#lib/library/photos.svelte.ts';
  import Button from '#lib/ui/Button.svelte';
  import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
  import EmptyState from '#lib/ui/EmptyState.svelte';
  import Menu from '#lib/ui/Menu.svelte';
  import Spinner from '#lib/ui/Spinner.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import { PHOTO_DRAG, type PhotoAdder } from '../addPhotos.svelte.ts';
  import type { Autosave } from '../autosave.svelte.ts';
  import { commands, type Shell } from '../commands.ts';
  import type { PhotoCutouts } from '../cutout.svelte.ts';
  import { getEditor } from '../store.svelte.ts';

  type Props = {
    library: PhotoLibrary;
    photos: PhotoAdder;
    cutouts: PhotoCutouts;
    autosave: Autosave;
    shell: Shell;
  };

  let { library, photos, cutouts, autosave, shell }: Props = $props();

  const store = getEditor();

  let doomed = $state.raw<Asset | null>(null);
  let confirming = $state(false);
  let root = $state<HTMLElement>();

  onMount(() => {
    if (!library.loaded) library.load();
  });

  /** Loads the next page when the end of the list comes into view. */
  const loadNear: Attachment = (node) => {
    // Runs again after each page, so that a list that is still not full loads the next one.
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    library.items;
    // A page that failed waits for the button.
    if (library.loading || library.error) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) library.load();
    });
    observer.observe(node);
    return () => observer.disconnect();
  };

  function add(photo: Asset) {
    if (!library.isGoing(photo.id)) photos.addAsset(photo);
  }

  function drag(event: DragEvent, photo: Asset) {
    photos.dragged = photo;
    event.dataTransfer!.setData(PHOTO_DRAG, photo.id);
    event.dataTransfer!.effectAllowed = 'copy';
  }

  function keydown(event: KeyboardEvent, photo: Asset) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Space would also be the hand tool.
    event.preventDefault();
    if (!event.repeat) add(photo);
  }

  async function remove() {
    if (!doomed) return;
    const { id } = doomed;
    // It can be one of them, uploaded but not in the design yet.
    if (photos.busy) {
      toasts.show('The photo was not deleted, because others are still being added. Try again.');
      return;
    }
    // The server keeps a photo that a design uses, so it has to know this one as it is now.
    if (!(await autosave.saveNow())) {
      // With a conflict, the question about that is on screen now.
      if (!autosave.asking) {
        toasts.show(
          'The photo was not deleted, because this design could not be saved. Try again.'
        );
      }
      return;
    }
    const index = library.items.findIndex((photo) => photo.id === id);
    try {
      await library.remove(id);
    } catch (error) {
      const used = error instanceof ApiError && error.code === 'ASSET_IN_USE';
      toasts.show(failure(error) + (used ? ' You can delete it when no design uses it.' : ''));
      return;
    }
    // A design with a photo that no longer exists cannot be saved. Undo must not bring it back, and it
    // can be in the design again since the save.
    photos.forget(id);
    cutouts.forget(id);
    store.rewrite((doc) => withoutPhoto(doc, id));
    toasts.show('Photo deleted');
    await tick();
    // The photo that had the focus is gone: go to the one that took its place.
    const next = library.items[index] ?? library.items[index - 1];
    root?.querySelector<HTMLElement>(next ? `[data-photo="${next.id}"]` : 'button')?.focus();
  }
</script>

<div class="flex flex-col gap-3" bind:this={root}>
  <div class="flex flex-wrap gap-2">
    <Button variant="primary" onclick={() => commands.addPhotos.run(store, shell)}>
      <ImagePlus size={16} aria-hidden="true" />Add photos
    </Button>
    <PasteButton onfiles={(files) => photos.addFiles(files)} />
    <Button onclick={() => commands.addFrame.run(store, shell)}>
      <SquareDashed size={16} aria-hidden="true" />{commands.addFrame.label}
    </Button>
  </div>

  {#if library.items.length > 0}
    <ul class="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2" aria-label="Your photos">
      {#each library.items as photo (photo.id)}
        {const isGoing = $derived(library.isGoing(photo.id))}
        <li class={['group relative', isGoing && 'opacity-50']}>
          <!-- Not a button, because Firefox does not drag those. A double click adds one photo. -->
          <div
            class="ui-checkerboard aspect-square cursor-pointer overflow-hidden rounded-control"
            role="button"
            tabindex="0"
            draggable={!isGoing}
            aria-disabled={isGoing}
            aria-label="Add {photo.name}"
            title={photo.name}
            data-photo={photo.id}
            onclick={(event) => {
              if (event.detail < 2) add(photo);
            }}
            onkeydown={(event) => keydown(event, photo)}
            ondragstart={(event) => drag(event, photo)}
            ondragend={() => (photos.dragged = null)}
          >
            <img
              class="size-full object-cover"
              src={thumbnailUrl(photo.id)}
              alt=""
              loading="lazy"
              draggable="false"
            />
          </div>
          <div
            class="absolute top-1 right-1 rounded-control bg-panel opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-data-[state=open]:opacity-100 pointer-coarse:opacity-100"
          >
            <Menu
              label="Actions for {photo.name}"
              items={[
                {
                  label: 'Delete photo',
                  icon: Trash,
                  danger: true,
                  disabled: isGoing,
                  onselect: () => {
                    doomed = photo;
                    confirming = true;
                  }
                }
              ]}
            >
              {#snippet icon()}<Ellipsis size={16} />{/snippet}
            </Menu>
          </div>
        </li>
      {/each}
    </ul>
  {:else if library.loaded && library.cursor === null}
    <EmptyState
      title="You have no photos yet."
      text="Add some, or paste or drop them on the design."
    />
  {/if}

  {#if !library.loaded || library.cursor !== null}
    <div class="flex flex-col items-center gap-2" {@attach library.loaded && loadNear}>
      {#if library.error}
        <p class="text-danger" role="alert">{library.error}</p>
        <Button onclick={() => library.load()}>Try again</Button>
      {:else}
        <Spinner label="Loading photos" />
      {/if}
    </div>
  {/if}
</div>

<ConfirmDialog
  bind:open={confirming}
  title="Delete photo?"
  message="“{doomed?.name}” will be deleted for good. This cannot be undone."
  confirmLabel="Delete photo"
  onconfirm={remove}
/>
