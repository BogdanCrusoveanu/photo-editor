<script lang="ts">
  // What there is to see of the design itself, when nothing is selected.

  import { getEditor } from '../store.svelte.ts';

  const store = getEditor();
</script>

<p class="text-muted">Design, {store.doc.width} × {store.doc.height} px</p>
