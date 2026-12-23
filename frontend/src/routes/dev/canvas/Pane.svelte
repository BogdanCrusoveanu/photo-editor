<script lang="ts">
  import Canvas from '#lib/editor/Canvas.svelte';
  import { EditorStore, setEditor } from '#lib/editor/store.svelte.ts';
  import type { DesignDoc } from '#lib/doc/types.ts';

  type Props = { doc: DesignDoc; urlOf: (assetId: string) => string };
  let { doc, urlOf }: Props = $props();

  // One store for the life of the pane.
  // svelte-ignore state_referenced_locally
  const store = setEditor(new EditorStore(doc));
</script>

<figure class="flex flex-col gap-1">
  <div class="h-96 border border-border"><Canvas {urlOf} /></div>
  <figcaption class="text-muted">
    {doc.shape.kind} · {doc.background.kind} · {Math.round(store.view.zoom * 100)}%
  </figcaption>
</figure>
