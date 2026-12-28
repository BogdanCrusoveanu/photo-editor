<script lang="ts">
  // The design on screen. Drawing is done by `StageController`, this only passes changes on.

  import { untrack } from 'svelte';
  import type { PhotoSize, Point } from '#lib/doc/geometry.ts';
  import type { DesignDoc } from '#lib/doc/types.ts';
  import type { LocalImages } from './render/imageCache.ts';
  import { StageController } from './render/StageController.ts';
  import { getEditor } from './store.svelte.ts';
  import type { MenuTarget } from './tools/select.ts';

  type Props = {
    /** What to draw, if it is more than the design of the store: also photos that are on their way. */
    doc?: DesignDoc;
    /** Where a photo is loaded from. */
    urlOf?: (assetId: string) => string;
    /** Asked first, for photos that need no loading. */
    imageOf?: LocalImages;
    /** The selection or the canvas itself wants its menu, at a point of the window. */
    onmenu?: (at: Point, target: MenuTarget) => void;
  };

  let { doc, urlOf, imageOf, onmenu }: Props = $props();

  const store = getEditor();
  let controller = $state.raw<StageController>();
  let container: HTMLDivElement | undefined;

  /** As if the wheel had turned over the canvas, for what lies on top of it. */
  export function wheel(event: WheelEvent) {
    container?.dispatchEvent(new WheelEvent('wheel', event));
  }

  export function fit() {
    controller?.fit();
  }

  /** The middle of the canvas stays in place. */
  export function zoomTo(zoom: number) {
    controller?.zoomTo(zoom);
  }

  /** The middle of what is on screen, in design pixels. */
  export function middle(): Point {
    return controller?.middle ?? { x: store.doc.width / 2, y: store.doc.height / 2 };
  }

  /** The size of a photo, or `null` while it is not loaded. */
  export function photoSize(assetId: string): PhotoSize | null {
    return controller?.photoSize(assetId) ?? null;
  }

  /** Where in the design the pointer is, or `null` if it is not over the canvas. */
  export function pointAt(event: MouseEvent): Point | null {
    return controller?.pointAt(event) ?? null;
  }

  function stage(node: HTMLDivElement) {
    container = node;
    const created = new StageController(node, {
      store,
      onview: (view) => (store.view = view),
      onmenu: (at, target) => onmenu?.(at, target),
      // Read once: other functions must not build the stage again.
      urlOf: untrack(() => urlOf),
      imageOf: untrack(() => imageOf)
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

  $effect(() => controller?.setDoc(doc ?? store.doc));
  $effect(() => controller?.setView(store.view));
  $effect(() => {
    // They decide which handles show. The document is followed by `setDoc`.
    void [store.selection, store.tool, store.mode];
    untrack(() => controller?.refreshSelection());
  });
  $effect(() => {
    void store.hovered;
    untrack(() => controller?.refreshHover());
  });
</script>

<!-- A finger or a trackpad over the canvas must not zoom the page or go back a page. What it does
  instead is up to `StageController`. -->
<div
  class={[
    'relative size-full touch-none select-none overflow-hidden overscroll-none bg-bg',
    store.tool === 'hand' && 'cursor-grab active:cursor-grabbing',
    store.tool === 'shape' && 'cursor-crosshair',
    store.tool === 'text' && 'cursor-text',
    store.tool === 'select' && store.adjusting !== null && 'cursor-move'
  ]}
>
  <!-- Absolute, so that the canvas never decides how large its place is. -->
  <div class="absolute inset-0" {@attach stage}></div>
</div>
