<script lang="ts">
  // The stroke of the selected shapes, drawn inside their edge. A width of 0 is none, which keeps
  // the colour for the next one.

  import { canEdit, updateItems } from '#lib/doc/ops.ts';
  import { MAX_SIDE } from '#lib/doc/presets.ts';
  import type { DesignDoc, ShapeItem, Stroke } from '#lib/doc/types.ts';
  import ColorField from '#lib/ui/ColorField.svelte';
  import NumberField from '#lib/ui/NumberField.svelte';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import { shared } from './properties.ts';
  import type { SectionProps } from './sections.ts';

  let { items }: SectionProps = $props();

  const store = getEditor();
  // The panel makes this section anew for another selection, so these are its items for good.
  const ids = store.selection;

  const editable = $derived(items.some(canEdit));
  const shown = $derived((editable ? items.filter(canEdit) : items) as ShapeItem[]);
  const widths = $derived(shown.map((item) => item.stroke?.width ?? 0));
  const width = $derived(shared(widths));
  // That of a stroke that shows, before one that was turned down to nothing.
  const color = $derived(
    (shown.find((item) => (item.stroke?.width ?? 0) > 0) ?? shown.find((item) => item.stroke))
      ?.stroke?.color ?? '#000000'
  );

  const apply = (doc: DesignDoc, change: (stroke: Stroke) => Stroke) =>
    updateItems(doc, ids, (item) =>
      item.kind === 'shape' ? { stroke: change(item.stroke ?? { width: 0, color: '#000000' }) } : {}
    );
  const resize = sliding(store, 'Change stroke', (doc, width) =>
    apply(doc, (stroke) => ({ ...stroke, width }))
  );
  const paint = sliding<string>(store, 'Change stroke', (doc, color) =>
    apply(doc, (stroke) => ({ ...stroke, color }))
  );
</script>

<div
  role="group"
  aria-label="Stroke"
  class="flex flex-col items-start gap-2"
  title={editable ? undefined : 'Locked. Unlock to change it.'}
>
  <NumberField
    label="Stroke width"
    value={Number.isNaN(width) ? widths[0]! : width}
    mixed={Number.isNaN(width)}
    unit="px"
    min={0}
    max={MAX_SIDE / 2}
    disabled={!editable}
    {...resize}
  />
  {#if widths.some((width) => width > 0)}
    <ColorField label="Stroke colour" value={color} disabled={!editable} {...paint} />
  {/if}
</div>
