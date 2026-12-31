<script lang="ts">
  // The frame of the editor around the canvas. One for each open design.

  import X from '@lucide/svelte/icons/x';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { on } from 'svelte/events';
  import { MediaQuery } from 'svelte/reactivity';
  import { beforeNavigate, goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { ApiError, get } from '#lib/api/client.ts';
  import type { Design } from '#lib/api/generated/Design.ts';
  import { APP_NAME } from '#lib/app.ts';
  import type { DesignDoc } from '#lib/doc/types.ts';
  import { addFonts, isFontFile } from '#lib/fonts/add.ts';
  import { ownFonts } from '#lib/fonts/own.svelte.ts';
  import { readClipboard } from '#lib/intake/clipboard.ts';
  import { dropTarget } from '#lib/intake/drop.ts';
  import { pickFiles } from '#lib/intake/pick.ts';
  import { PhotoLibrary } from '#lib/library/photos.svelte.ts';
  import { takePng } from '#lib/library/use.ts';
  import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { toasts, type ToastData } from '#lib/ui/toasts.svelte.ts';
  import AdjustBar from './AdjustBar.svelte';
  import { PHOTO_DRAG, PhotoAdder } from './addPhotos.svelte.ts';
  import { Autosave } from './autosave.svelte.ts';
  import Canvas from './Canvas.svelte';
  import { ItemClipboard } from './clipboard.ts';
  import { selectedPhoto, type Shell } from './commands.ts';
  import ConflictDialog from './ConflictDialog.svelte';
  import { PhotoCutouts } from './cutout.svelte.ts';
  import CutoutRings from './CutoutRings.svelte';
  import { takeEdited } from './editPhoto.ts';
  import ExportDialog from './ExportDialog.svelte';
  import FloatingBar from './FloatingBar.svelte';
  import ItemMenu from './ItemMenu.svelte';
  import { renamer } from './open.ts';
  import { Panels, type Panel } from './panels.svelte.ts';
  import { Thumbnails } from './thumbnail.ts';
  import CollagePanel from './panels/CollagePanel.svelte';
  import LayersPanel from './panels/LayersPanel.svelte';
  import PhotosPanel from './panels/PhotosPanel.svelte';
  import PropertiesPanel from './panels/PropertiesPanel.svelte';
  import ShapesPanel from './panels/ShapesPanel.svelte';
  import TextPanel from './panels/TextPanel.svelte';
  import { isDialogOpen, Keyboard } from './shortcuts.ts';
  import ShortcutsDialog from './ShortcutsDialog.svelte';
  import { EditorStore, setEditor } from './store.svelte.ts';
  import TextEditor from './TextEditor.svelte';
  import ToolStrip from './ToolStrip.svelte';
  import { fitTexts } from './tools/text.ts';
  import TopBar from './TopBar.svelte';
  import UploadRings from './UploadRings.svelte';

  type Props = { design: Design; doc: DesignDoc };
  let { design, doc }: Props = $props();

  // Read once: the page builds a new shell for another design.
  // svelte-ignore state_referenced_locally
  const store = setEditor(new EditorStore(doc));
  onDestroy(fitTexts(store));
  // Also those that were added elsewhere since the last time.
  void ownFonts.refresh();
  // svelte-ignore state_referenced_locally
  let name = $state(design.name);

  const panels = new Panels();
  const small = new MediaQuery('max-width: 899.98px');
  const narrow = $derived(small.current);
  let canvas = $state<Canvas>();
  let itemMenu = $state<ItemMenu>();

  const titles: Record<Panel, string> = {
    photos: 'Photos',
    layers: 'Layers',
    collage: 'Collage',
    shapes: 'Shapes',
    text: 'Text',
    properties: 'Properties'
  };

  // svelte-ignore state_referenced_locally
  const rename = renamer(
    design.id,
    design.name,
    (next) => (name = next),
    (message) => toasts.show(message)
  );

  // svelte-ignore state_referenced_locally
  const thumbnails = new Thumbnails(design.id, design.hasThumbnail ? null : doc);
  // svelte-ignore state_referenced_locally
  const autosave = new Autosave(
    store,
    design,
    (message) => toasts.show(message),
    (held) => (held ? thumbnails.saved(held) : thumbnails.drop())
  );
  onDestroy(() => {
    autosave.stop();
    thumbnails.leave();
  });
  $effect(() => {
    void [store.doc, store.isChanging];
    untrack(() => autosave.changed());
  });

  const library = new PhotoLibrary();
  onDestroy(library.listen());
  /** The buttons of messages, such as "Try again", which mean nothing once this design is closed. */
  const offers = new WeakSet<object>();
  function report(message: string, action?: ToastData['action']) {
    if (action) offers.add(action);
    toasts.show(message, action);
  }
  const photos = new PhotoAdder(store, {
    middle: () => canvas!.middle(),
    onuploaded: (photo) => library.add(photo),
    report
  });
  const shown = $derived(photos.shown);
  onMount(() => {
    const png = takePng(design.id);
    if (!png) return;
    const at = { x: store.doc.width / 2, y: store.doc.height / 2 };
    photos.addAsset(png, { kind: 'add', at, frame: null, fills: false });
  });
  const cutouts = new PhotoCutouts(store, { untilFree: () => photos.untilFree(), report });
  // svelte-ignore state_referenced_locally
  const edited = takeEdited(design.id);
  if (edited) cutouts.apply(edited);
  $effect(() => {
    const assetId = selectedPhoto(store)?.content.assetId;
    if (assetId) untrack(() => void cutouts.learn(assetId));
  });
  onDestroy(() => {
    cutouts.close();
    photos.cancelAll();
    for (const { id, action } of toasts.list) if (action && offers.has(action)) toasts.dismiss(id);
  });
  $effect(() => {
    if (!store.isChanging && !store.live) untrack(() => photos.release());
  });

  // svelte-ignore state_referenced_locally
  const items = new ItemClipboard(store, {
    designId: design.id,
    report,
    hasPhoto: async (id) => {
      try {
        await get(`/api/assets/${encodeURIComponent(id)}`);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'NOT_FOUND') return false;
        throw error;
      }
    },
    isGone: (id) => photos.isGone(id),
    untilFree: () => photos.untilFree()
  });
  onDestroy(() => items.close());

  function oncopy(event: ClipboardEvent) {
    if (!isDialogOpen()) items.copy(event);
  }

  function oncut(event: ClipboardEvent) {
    if (!isDialogOpen()) items.cut(event);
  }

  function onpaste(event: ClipboardEvent) {
    if (isDialogOpen() || items.paste(event)) return;
    const { files, problem } = readClipboard(event);
    if (files.length > 0 || problem) event.preventDefault();
    if (problem) toasts.show(problem);
    photos.addFiles(files);
  }

  /** What is dropped beside the canvas goes to its middle. */
  const targetOf = (event: DragEvent) => photos.targetAt(canvas!.pointAt(event));

  function dropFiles(files: File[], event: DragEvent) {
    const fonts = files.filter(isFontFile);
    const others = files.filter((file) => !isFontFile(file));
    if (fonts.length > 0) void addFonts(fonts);
    if (others.length > 0) photos.addFiles(others, targetOf(event));
  }

  /** A photo from the panel. */
  function dropPhoto(_files: File[], event: DragEvent) {
    const { dragged } = photos;
    if (dragged && !library.isGoing(dragged.id)) photos.addAsset(dragged, targetOf(event));
  }

  let helpOpen = $state(false);
  let exportOpen = $state(false);
  const shell: Shell = {
    zoomTo: (zoom) => canvas?.zoomTo(zoom),
    fit: () => canvas?.fit(),
    save: () => autosave.saveNow(),
    export: () => (exportOpen = true),
    showShortcuts: () => (helpOpen = true),
    clipboard: (action) => {
      // Text that is selected on the page would be copied instead.
      getSelection()?.removeAllRanges();
      document.execCommand(action);
    },
    addPhotos: async () => photos.addFiles(await pickFiles()),
    replacePhoto: async (id) =>
      photos.addFiles(await pickFiles({ multiple: false }), { kind: 'replace', id }),
    photoSize: (assetId) => canvas?.photoSize(assetId) ?? null,
    middle: () => canvas!.middle(),
    report,
    cutouts,
    // Changes that are not saved are saved on the way out, and the PNG creator reads the saved design.
    editCutout: (item) => {
      const query = new URLSearchParams({ design: design.id, item });
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, with a query
      void goto(`${resolve('png')}?${query}`);
    }
  };
  const keyboard = new Keyboard(store, shell);

  /** Goes where the user last asked to go. */
  let leave = () => {};
  /** Whether that waits for a save. */
  let waiting = false;
  let confirmLeave = $state(false);
  let confirmStop = $state(false);

  beforeNavigate((navigation) => {
    if (!autosave.dirty && !photos.busy) return;
    // When the page is being closed, this shows the browser's warning.
    navigation.cancel();
    if (navigation.willUnload || !navigation.to) return;
    const { url } = navigation.to;
    leave = () => {
      if (navigation.type === 'popstate') history.go(navigation.delta);
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- an address from the router
      else goto(url);
    };
    if (photos.busy) confirmStop = true;
    else saveAndLeave();
  });

  async function saveAndLeave() {
    if (waiting) return;
    waiting = true;
    try {
      // A conflict that was left open has been asked about before. Then there must be a way out.
      if (!autosave.conflict && (await autosave.saveNow())) leave();
      else if (!autosave.asking) confirmLeave = true;
    } finally {
      waiting = false;
    }
  }

  $effect(() => {
    // A sheet covers the photo or the text.
    if (store.mode.kind !== 'normal') panels.sheet = null;
  });

  const buttonOf = (panel: Panel | null) =>
    document.querySelector<HTMLElement>(`[data-panel="${panel}"]`);

  /** The focus goes back to the button that opens the sheet, not to nowhere. */
  function closeSheet() {
    const button = buttonOf(panels.sheet);
    panels.sheet = null;
    button?.focus();
  }

  /** The properties are those of the design when nothing is selected. */
  async function showDesign() {
    store.selection = [];
    // On a wide screen they are always there.
    if (!narrow) return;
    panels.sheet = 'properties';
    await tick();
    buttonOf('properties')?.focus();
  }

  /** Escape closes the sheet while the focus is in it. */
  function escapable(sheet: HTMLElement) {
    // Not `addEventListener`, which would hear of the key before the handlers of what is inside.
    return on(sheet, 'keydown', (event) => {
      // Escape can belong to something inside, or to an input method that is composing.
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      // It closes the sheet alone, and the selection stays.
      event.preventDefault();
      closeSheet();
    });
  }
</script>

<svelte:head>
  <title>{name} · {APP_NAME}</title>
</svelte:head>

<svelte:window
  ononline={() => autosave.online()}
  onkeydown={keyboard.down}
  onkeyup={keyboard.up}
  onfocusin={keyboard.focus}
  onpointerdown={keyboard.press}
  onblur={keyboard.release}
  {oncopy}
  {oncut}
  {onpaste}
/>

<!-- What each panel holds comes with the story that builds it. -->
{#snippet content(panel: Panel)}
  {#if panel === 'properties'}
    <PropertiesPanel {shell} />
  {:else if panel === 'photos'}
    <PhotosPanel {library} {photos} {cutouts} {autosave} {shell} />
  {:else if panel === 'collage'}
    <CollagePanel {shell} />
  {:else if panel === 'shapes'}
    <!-- The sheet of a narrow screen would cover the design. -->
    <ShapesPanel {shell} onchosen={() => (panels.sheet = null)} />
  {:else if panel === 'layers'}
    <LayersPanel onbackground={showDesign} />
  {:else}
    <TextPanel {shell} onchosen={() => (panels.sheet = null)} />
  {/if}
{/snippet}

{#snippet side(panel: Panel, width: string, edge: string)}
  <aside
    class={['shrink-0 overflow-y-auto border-border bg-panel p-3', width, edge]}
    aria-label={titles[panel]}
  >
    <h2 class="mb-2 font-semibold">{titles[panel]}</h2>
    {@render content(panel)}
  </aside>
{/snippet}

<!-- All of it takes files: the browser would open one that lands beside the canvas. -->
<div class="flex h-dvh flex-col overflow-hidden" {@attach dropTarget(dropFiles)}>
  <TopBar {name} {narrow} {autosave} {shell} onrename={rename} />

  <!-- Reversed when narrow, which puts the strip at the bottom. -->
  <div class={['flex min-h-0 flex-1', narrow && 'flex-col-reverse']}>
    <ToolStrip {panels} {narrow} />
    {#if !narrow && panels.left}
      {@render side(panels.left, 'w-65', 'border-r')}
    {/if}

    <main class="relative min-h-0 min-w-0 flex-1">
      <h1 class="sr-only">{name}</h1>
      <!-- Without the panels, so that a photo can be put back there. Isolated, so that the highlight
        stays under the sheet. -->
      <div class="absolute inset-0 isolate" {@attach dropTarget(dropPhoto, PHOTO_DRAG)}>
        <Canvas
          bind:this={canvas}
          doc={shown.doc}
          imageOf={(id) => cutouts.imageOf(id) ?? photos.imageOf(id)}
          onmenu={(at, target) => itemMenu?.show(at, target)}
        />
        <TextEditor {shell} onwheel={(event) => canvas?.wheel(event)} />
        <UploadRings {photos} arriving={shown.arriving} />
        <CutoutRings {cutouts} />
        <FloatingBar {shell} />
        <AdjustBar {shell} />
      </div>
      <ItemMenu bind:this={itemMenu} {shell} />

      {#if narrow && panels.sheet}
        <section
          class="absolute inset-x-0 bottom-0 flex max-h-[60%] flex-col rounded-t-panel border-t border-border bg-panel shadow-(--shadow-popup)"
          aria-label={titles[panels.sheet]}
          {@attach escapable}
        >
          <div class="flex items-center justify-between py-1 pr-1 pl-3">
            <h2 class="font-semibold">{titles[panels.sheet]}</h2>
            <IconButton label="Close" onclick={closeSheet}>
              <X size={16} />
            </IconButton>
          </div>
          <div class="overflow-y-auto overscroll-contain px-3 pb-3">
            {@render content(panels.sheet)}
          </div>
        </section>
      {/if}
    </main>

    {#if !narrow}
      {@render side('properties', 'w-70', 'border-l')}
    {/if}
  </div>
</div>

<ShortcutsDialog bind:open={helpOpen} />
<ExportDialog bind:open={exportOpen} doc={store.doc} {name} busy={photos.busy} />
<ConflictDialog {autosave} {name} />
<ConfirmDialog
  bind:open={confirmStop}
  title="Stop adding photos?"
  message="Your photos are still being uploaded, and leaving stops that."
  confirmLabel="Stop and leave"
  onconfirm={() => {
    photos.cancelAll();
    saveAndLeave();
  }}
/>
<ConfirmDialog
  bind:open={confirmLeave}
  title="Leave without saving?"
  message="Your last changes are not saved, and leaving loses them."
  confirmLabel="Leave without saving"
  onconfirm={() => {
    autosave.forget();
    leave();
  }}
/>
