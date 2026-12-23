<script lang="ts">
  // The design on screen. Drawing is done by `StageController`, this only passes changes on.

  import { untrack } from 'svelte';
  import type { Point } from '#lib/doc/geometry.ts';
  import { StageController } from './render/StageController.ts';
  import { getEditor } from './store.svelte.ts';

  type Props = {
    /** Where a photo is loaded from. */
    urlOf?: (assetId: string) => string;
    /** The selection wants its menu, at a point of the window. */
    onmenu?: (at: Point) => void;
  };

  let { urlOf, onmenu }: Props = $props();

  const store = getEditor();
  let controller = $state.raw<StageController>();

  export function fit() {
    controller?.fit();
  }

  /** The middle of the canvas stays in place. */
  export function zoomTo(zoom: number) {
    controller?.zoomTo(zoom);
  }

  function stage(node: HTMLDivElement) {
    const created = new StageController(node, {
      store,
      onview: (view) => (store.view = view),
      onmenu: (at) => onmenu?.(at),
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

<!-- A finger or a trackpad over the canvas must not zoom the page or go back a page. What it does
  instead is up to `StageController`. -->
<div
  class={[
    'relative size-full touch-none select-none overflow-hidden overscroll-none bg-bg',
    store.tool === 'hand' && 'cursor-grab active:cursor-grabbing'
  ]}
>
  <!-- Absolute, so that the canvas never decides how large its place is. -->
  <div class="absolute inset-0" {@attach stage}></div>
</div>
