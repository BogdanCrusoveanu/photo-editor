<script lang="ts">
  // Opacity and flipping of the selected items.

  // Lucide names these icons after the axis, so each flip takes the icon with the other name.
  import FlipHorizontal from '@lucide/svelte/icons/flip-vertical-2';
  import FlipVertical from '@lucide/svelte/icons/flip-horizontal-2';
  import { canEdit, updateItems } from '#lib/doc/ops.ts';
  import IconButton from '#lib/ui/IconButton.svelte';
  import Slider from '#lib/ui/Slider.svelte';
  import { sliding } from '../sliding.ts';
  import { getEditor } from '../store.svelte.ts';
  import { shared } from './properties.ts';
  import type { SectionProps } from './sections.ts';

  let { items }: SectionProps = $props();

  const store = getEditor();

  const editable = $derived(items.some(canEdit));
  /** What the fields are about: those that can change, if any can. */
  const shown = $derived(editable ? items.filter(canEdit) : items);
  const opacity = $derived(shared(shown.map((item) => item.opacity)));
  const mixed = $derived(Number.isNaN(opacity));

  // The panel makes this section anew for another selection, so these are its items for good.
  const ids = store.selection;
  const fade = sliding(store, 'Change opacity', (doc, percent) =>
    updateItems(doc, ids, { opacity: percent / 100 })
  );

  function flip(key: 'flipX' | 'flipY', label: string) {
    const flipped = !shown.every((item) => item[key]);
    store.change(label, (doc) => updateItems(doc, ids, { [key]: flipped }));
  }
</script>

<div role="group" aria-label="Look" title={editable ? undefined : 'Locked. Unlock to change it.'}>
  <h3 class="ui-label mb-1">Look</h3>
  <Slider
    label="Opacity"
    value={Math.round((mixed ? shown[0]!.opacity : opacity) * 100)}
    defaultValue={100}
    format={(percent) => (mixed ? 'Mixed' : `${percent}%`)}
    {mixed}
    disabled={!editable}
    {...fade}
  />
  <div class="mt-1 flex gap-1">
    <IconButton
      label="Flip horizontally"
      pressed={shown.every((item) => item.flipX)}
      disabled={!editable}
      onclick={() => flip('flipX', 'Flip horizontally')}
    >
      <FlipHorizontal size={16} />
    </IconButton>
    <IconButton
      label="Flip vertically"
      pressed={shown.every((item) => item.flipY)}
      disabled={!editable}
      onclick={() => flip('flipY', 'Flip vertically')}
    >
      <FlipVertical size={16} />
    </IconButton>
  </div>
</div>
