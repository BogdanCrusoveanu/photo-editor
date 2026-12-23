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

  function stage(node: HTMLDivElement) {
    const created = new StageController(node, {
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
</script>

<div class="relative size-full overflow-hidden bg-bg">
  <!-- Absolute, so that the canvas never decides how large its place is. -->
  <div class="absolute inset-0" {@attach stage}></div>
</div>
