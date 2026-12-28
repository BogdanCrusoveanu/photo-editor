<script lang="ts">
  // The fill of the selected shapes. The fields show that of the first one that can change.

  import { canEdit, updateItems } from '#lib/doc/ops.ts';
  import type { DesignDoc, Fill, ShapeItem } from '#lib/doc/types.ts';
  import { getEditor } from '../store.svelte.ts';
  import FillFields from './FillFields.svelte';
  import type { SectionProps } from './sections.ts';

  let { items }: SectionProps = $props();

  const store = getEditor();
  // The panel makes this section anew for another selection, so these are its items for good.
  const ids = store.selection;

  const shown = $derived((items.find(canEdit) ?? items[0]) as ShapeItem);
  /** Whether those that can change have fills of several kinds. */
  const mixed = $derived(
    items.some(
      (item) => canEdit(item) && item.kind === 'shape' && item.fill.kind !== shown.fill.kind
    )
  );

  const apply = (doc: DesignDoc, change: (fill: Fill) => Fill) =>
    updateItems(doc, ids, (item) => (item.kind === 'shape' ? { fill: change(item.fill) } : {}));
</script>

<div title={canEdit(shown) ? undefined : 'Locked. Unlock to change it.'}>
  <FillFields
    label="Fill"
    fill={shown.fill}
    {apply}
    {mixed}
    fallback="#0b63ce"
    disabled={!canEdit(shown)}
  />
</div>
