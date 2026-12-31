<script lang="ts">
  // The uploaded photos and My PNGs. A click adds one to the design, and so does dragging it there.

  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import SquareDashed from '@lucide/svelte/icons/square-dashed';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { onMount, tick } from 'svelte';
  import type { Asset } from '#lib/api/generated/Asset.ts';
  import { withoutPhoto } from '#lib/doc/photos.ts';
  import PasteButton from '#lib/intake/PasteButton.svelte';
  import { loadNear } from '#lib/library/near.ts';
  import NothingFound from '#lib/library/NothingFound.svelte';
  import { notDeleted, thumbnailUrl, type PhotoLibrary } from '#lib/library/photos.svelte.ts';
  import RenameField from '#lib/library/RenameField.svelte';
  import SearchField from '#lib/library/SearchField.svelte';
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
  let field = $state<ReturnType<typeof SearchField>>();
  /** The one that is being renamed. */
  let renaming = $state<string | null>(null);
  let nameField = $state<ReturnType<typeof RenameField>>();

  const KINDS = [
    { kind: null, label: 'All' },
    { kind: 'upload', label: 'Photos' },
    { kind: 'cutout', label: 'My PNGs' }
  ] as const;
  const NO_PHOTOS = {
    title: 'You have no photos yet.',
    text: 'Add some, or paste or drop them on the design.'
  };
  const EMPTY = {
    all: NO_PHOTOS,
    upload: NO_PHOTOS,
    cutout: {
      title: 'You have no PNGs yet.',
      text: 'Those that you save in the PNG creator show up here.'
    }
  };
  const word = (photo: Asset | null) => (photo?.kind === 'cutout' ? 'PNG' : 'photo');

  onMount(() => {
    if (!library.loaded) library.load();
  });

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

  async function closeRename(id: string, refocus: boolean) {
    // The field of another one can be open by now.
    if (renaming === id) renaming = null;
    if (!refocus) return;
    await tick();
    root?.querySelector<HTMLElement>(`[data-photo="${id}"]`)?.focus();
  }

  // The menu gives the focus back to its button, which would take it from the name field.
  function focusName(event: Event, id: string) {
    if (renaming !== id) return;
    event.preventDefault();
    // The field can still be on its way.
    void tick().then(() => nameField?.focus());
  }

  async function remove() {
    if (!doomed) return;
    const photo = doomed;
    const { id } = photo;
    // It can be one of them, uploaded but not in the design yet.
    if (photos.busy) {
      toasts.show(
        `The ${word(photo)} was not deleted, because photos are still being added. Try again.`
      );
      return;
    }
    // The server keeps a photo that a design uses, so it has to know this one as it is now.
    if (!(await autosave.saveNow())) {
      // With a conflict, the question about that is on screen now.
      if (!autosave.asking) {
        toasts.show(
          `The ${word(photo)} was not deleted, because this design could not be saved. Try again.`
        );
      }
      return;
    }
    const index = library.items.findIndex((photo) => photo.id === id);
    try {
      await library.remove(id);
    } catch (error) {
      toasts.show(notDeleted(photo, error));
      return;
    }
    // A design with a photo that no longer exists cannot be saved. Undo must not bring it back, and it
    // can be in the design again since the save.
    photos.forget(id);
    cutouts.forget(id);
    store.rewrite((doc) => withoutPhoto(doc, id));
    toasts.show(photo.kind === 'cutout' ? 'PNG deleted' : 'Photo deleted');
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

  <SearchField bind:this={field} {library} label="Search by name" />
  <div class="flex flex-wrap gap-1" role="group" aria-label="Show">
    {#each KINDS as { kind, label } (label)}
      <Button
        class="!px-2 text-xs aria-pressed:!border-accent aria-pressed:shadow-[inset_0_0_0_1px_var(--accent)]"
        aria-pressed={library.kind === kind}
        onclick={() => library.showKind(kind)}
      >
        {label}
      </Button>
    {/each}
  </div>

  {#if library.items.length > 0}
    <ul
      class={[
        'grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2',
        library.stale && 'opacity-50'
      ]}
      aria-label={library.shown.kind === 'cutout' ? 'My PNGs' : 'Your photos'}
      aria-busy={library.stale}
    >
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
              class={['size-full', photo.kind === 'cutout' ? 'object-contain' : 'object-cover']}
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
              oncloseautofocus={(event) => focusName(event, photo.id)}
              items={[
                {
                  label: 'Rename',
                  icon: Pencil,
                  disabled: isGoing,
                  onselect: () => (renaming = photo.id)
                },
                {
                  label: `Delete ${word(photo)}`,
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
          {#if renaming === photo.id}
            <RenameField
              bind:this={nameField}
              name={photo.name}
              label="Name"
              onrename={(name) => library.rename(photo.id, name)}
              onclose={(refocus) => closeRename(photo.id, refocus)}
            />
          {:else}
            <p class="truncate text-xs text-muted" title={photo.name}>{photo.name}</p>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if library.loaded && library.cursor === null}
    {#if library.shown.q}
      <NothingFound {library} oncleared={() => field?.focus()} />
    {:else}
      <EmptyState {...EMPTY[library.shown.kind ?? 'all']} />
    {/if}
  {/if}

  {#if !library.loaded || library.cursor !== null}
    <div class="flex flex-col items-center gap-2" {@attach library.loaded && loadNear(library)}>
      {#if library.error}
        <p class="text-danger" role="alert">{library.error}</p>
        <Button onclick={() => library.load()}>Try again</Button>
      {:else}
        <Spinner label={library.kind === 'cutout' ? 'Loading PNGs' : 'Loading photos'} />
      {/if}
    </div>
  {/if}
</div>

<ConfirmDialog
  bind:open={confirming}
  title="Delete {word(doomed)}?"
  message="“{doomed?.name}” will be deleted for good. This cannot be undone."
  confirmLabel="Delete {word(doomed)}"
  onconfirm={remove}
/>
