<script lang="ts">
  // The design on screen. Drawing is done by `StageController`, this only passes changes on.

  import { untrack } from 'svelte';
  import { StageController } from './render/StageController.ts';
  import { getEditor } from './store.svelte.ts';

  type Props = {
    /** Where a photo is loaded from. */
    urlOf?: (assetId: string) => string;
  };

  let { urlOf }: Props = $props();

  const store = getEditor();
  let controller = $state.raw<StageController>();

  export function fit() {
    controller?.fit();
  }

  /** The middle of the canvas stays in place. */
  export function zoomTo(zoom: number) {
    controller?.zoomTo(zoom);
  }

  /** Safari zooms the page on a pinch whatever `touch-action` says. */
  function noPageZoom(node: HTMLDivElement) {
    const listeners = new AbortController();
    for (const type of ['gesturestart', 'gesturechange']) {
      node.addEventListener(type, (event) => event.preventDefault(), { signal: listeners.signal });
    }
    return () => listeners.abort();
  }

  function stage(node: HTMLDivElement) {
    const created = new StageController(node, {
      store,
      onview: (view) => (store.view = view),
      // Read once: another function must not build the stage again.
      urlOf: untrack(() => urlOf)
    });
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      created.setSize(width, height);
    });
    resize.observe(node);
    controller = created;
    return () => {
      resize.disconnect();
      created.destroy();
      controller = undefined;
    };
  }

  $effect(() => controller?.setDoc(store.doc));
  $effect(() => controller?.setView(store.view));
  $effect(() => {
    // Both decide which handles show. The document is followed by `setDoc`.
    void [store.selection, store.tool];
    untrack(() => controller?.refreshSelection());
  });
</script>

<!-- A finger or a trackpad over the canvas must not zoom the page or go back a page. The wheel is
  taken by `StageController`. -->
<div
  class={[
    'relative size-full touch-none select-none overflow-hidden overscroll-none bg-bg',
    store.tool === 'hand' && 'cursor-grab active:cursor-grabbing'
  ]}
  {@attach noPageZoom}
>
  <!-- Absolute, so that the canvas never decides how large its place is. -->
  <div class="absolute inset-0" {@attach stage}></div>
</div>
