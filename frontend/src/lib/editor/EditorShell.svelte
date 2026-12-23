<script lang="ts">
  // The frame of the editor around the canvas. One for each open design.

  import X from '@lucide/svelte/icons/x';
  import { MediaQuery } from 'svelte/reactivity';
  import type { Design } from '#lib/api/generated/Design.ts';
  import { APP_NAME } from '#lib/app.ts';
  import type { DesignDoc } from '#lib/doc/types.ts';
  import IconButton from '#lib/ui/IconButton.svelte';
  import { toasts } from '#lib/ui/toasts.svelte.ts';
  import Canvas from './Canvas.svelte';
  import { renamer } from './open.ts';
  import { Panels, type Panel } from './panels.svelte.ts';
  import { EditorStore, setEditor } from './store.svelte.ts';
  import ToolStrip from './ToolStrip.svelte';
  import TopBar from './TopBar.svelte';

  type Props = { design: Design; doc: DesignDoc };
  let { design, doc }: Props = $props();

  // Read once: the page builds a new shell for another design.
  // svelte-ignore state_referenced_locally
  const store = setEditor(new EditorStore(doc));
  // svelte-ignore state_referenced_locally
  let name = $state(design.name);

  const panels = new Panels();
  const small = new MediaQuery('max-width: 899.98px');
  const narrow = $derived(small.current);
  let canvas = $state<Canvas>();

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

  /** The focus goes back to the button that opens the sheet, not to nowhere. */
  function closeSheet() {
    const button = document.querySelector<HTMLElement>(`[data-panel="${panels.sheet}"]`);
    panels.sheet = null;
    button?.focus();
  }

  /** Escape closes the sheet while the focus is in it. */
  function escapable(sheet: HTMLElement) {
    const listeners = new AbortController();
    sheet.addEventListener(
      'keydown',
      (event) => {
        // Escape can belong to something inside, or to an input method that is composing.
        if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) closeSheet();
      },
      { signal: listeners.signal }
    );
    return () => listeners.abort();
  }
</script>

<svelte:head>
  <title>{name} · {APP_NAME}</title>
</svelte:head>

<!-- What each panel holds comes with the story that builds it. -->
{#snippet content(panel: Panel)}
  {#if panel === 'properties'}
    <p class="text-muted">
      {#if store.selection.length > 0}
        {store.selection.length} selected
      {:else}
        Design, {store.doc.width} × {store.doc.height} px
      {/if}
    </p>
  {:else}
    <p class="text-muted">Nothing here yet.</p>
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

<div class="flex h-dvh flex-col overflow-hidden">
  <TopBar
    {name}
    {narrow}
    onrename={rename}
    onzoom={(zoom) => canvas?.zoomTo(zoom)}
    onfit={() => canvas?.fit()}
  />

  <!-- Reversed when narrow, which puts the strip at the bottom. -->
  <div class={['flex min-h-0 flex-1', narrow && 'flex-col-reverse']}>
    <ToolStrip {panels} {narrow} />
    {#if !narrow && panels.left}
      {@render side(panels.left, 'w-65', 'border-r')}
    {/if}

    <main class="relative min-h-0 min-w-0 flex-1">
      <h1 class="sr-only">{name}</h1>
      <Canvas bind:this={canvas} />
      <!-- For the floating selection bar of story 043. -->
      <div class="pointer-events-none absolute inset-0"></div>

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
