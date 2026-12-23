<script lang="ts">
  // What can be done while a photo is adjusted in its frame. At the bottom of the canvas, where it stays
  // in place and hides little of the photo.

  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import { MAX_PHOTO_ZOOM } from '#lib/doc/geometry.ts';
  import { zoomPhoto } from '#lib/doc/photos.ts';
  import Button from '#lib/ui/Button.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { commands, selectedPhoto, type Shell } from './commands.ts';
  import { sliding } from './sliding.ts';
  import { getEditor } from './store.svelte.ts';

  let { shell }: { shell: Shell } = $props();

  const store = getEditor();
  const photo = $derived(store.adjusting === null ? null : selectedPhoto(store));

  const zooming = sliding(store, 'Zoom photo', (doc, zoom) =>
    photo ? zoomPhoto(doc, photo.id, shell.photoSize(photo.content.assetId), zoom) : doc
  );
</script>

{#if photo}
  <div
    class="absolute bottom-3 left-1/2 flex w-max max-w-[calc(100%-16px)] -translate-x-1/2 items-end gap-2 rounded-panel border border-border bg-panel p-2 shadow-(--shadow-popup)"
    role="toolbar"
    aria-label="Adjust photo"
  >
    <div class="w-40 min-w-20 shrink">
      <Slider
        label="Zoom"
        value={photo.content.zoom}
        min={1}
        max={MAX_PHOTO_ZOOM}
        step={0.05}
        defaultValue={1}
        format={(zoom) => `${zoom.toFixed(2)}×`}
        {...zooming}
      />
    </div>
    <IconButton
      label={commands.resetPosition.label}
      disabled={!commands.resetPosition.isEnabled(store)}
      onclick={() => commands.resetPosition.run(store)}
    >
      <RotateCcw size={16} />
    </IconButton>
    <Button onclick={() => commands.cancelAdjust.run(store)}>{commands.cancelAdjust.label}</Button>
    <Button variant="primary" onclick={() => commands.adjustPhoto.run(store)}>Done</Button>
  </div>
{/if}
